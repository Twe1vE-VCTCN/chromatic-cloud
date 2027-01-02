#include "fs_server.h"

#include "../config.h"
#include "../utils.h"
#include "ylt/easylog.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <random>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <commdlg.h>
#include <objbase.h>
#include <shlobj.h>
#include <shellapi.h>

#pragma comment(lib, "ws2_32.lib")

namespace chromatic::http {
namespace {

namespace fs = std::filesystem;

std::string to_utf8(const fs::path &p) {
  return utils::wstring_to_utf8(p.wstring());
}

fs::path from_utf8(const std::string &s) {
  return fs::path(utils::utf8_to_wstring(s));
}

std::string url_decode(const std::string &s) {
  std::string out;
  out.reserve(s.size());
  auto hex = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
  };
  for (size_t i = 0; i < s.size(); ++i) {
    if (s[i] == '+') {
      out.push_back(' ');
    } else if (s[i] == '%' && i + 2 < s.size()) {
      int a = hex(s[i + 1]), b = hex(s[i + 2]);
      if (a >= 0 && b >= 0) {
        out.push_back((char)(a * 16 + b));
        i += 2;
        continue;
      }
      out.push_back(s[i]);
    } else {
      out.push_back(s[i]);
    }
  }
  return out;
}

std::string query_param(const std::string &query, const std::string &key) {
  size_t pos = 0;
  while (pos < query.size()) {
    size_t amp = query.find('&', pos);
    std::string kv = query.substr(pos, amp == std::string::npos ? amp : amp - pos);
    size_t eq = kv.find('=');
    if (eq != std::string::npos && kv.substr(0, eq) == key) {
      return url_decode(kv.substr(eq + 1));
    }
    if (amp == std::string::npos) break;
    pos = amp + 1;
  }
  return {};
}

std::string json_escape(const std::string &s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (unsigned char c : s) {
    switch (c) {
    case '"': out += "\\\""; break;
    case '\\': out += "\\\\"; break;
    case '\n': out += "\\n"; break;
    case '\r': out += "\\r"; break;
    case '\t': out += "\\t"; break;
    default:
      if (c < 0x20) {
        char buf[8];
        snprintf(buf, sizeof(buf), "\\u%04x", c);
        out += buf;
      } else {
        out.push_back((char)c);
      }
    }
  }
  return out;
}

std::string rand_hex(size_t bytes) {
  std::random_device rd;
  std::mt19937 gen(rd() ^ (uint32_t)std::chrono::high_resolution_clock::now()
                               .time_since_epoch()
                               .count() ^ GetCurrentProcessId());
  std::uniform_int_distribution<int> dist(0, 15);
  static const char *digits = "0123456789abcdef";
  std::string s;
  s.reserve(bytes * 2);
  for (size_t i = 0; i < bytes * 2; ++i) s.push_back(digits[dist(gen)]);
  return s;
}

fs::path resolve_path(const std::string &raw) {
  std::string path = raw;
  std::replace(path.begin(), path.end(), '/', '\\');
  if (path.size() >= 2 && path[1] == ':') return from_utf8(path);
  return config::data_directory() / from_utf8(path);
}

std::string mime_type(const std::string &path) {
  std::string ext = path.substr(path.find_last_of('.') == std::string::npos
                                    ? path.size()
                                    : path.find_last_of('.') + 1);
  for (auto &c : ext) c = (char)std::tolower((unsigned char)c);
  static const std::unordered_map<std::string, std::string> mimes = {
      {"png", "image/png"},        {"jpg", "image/jpeg"},
      {"jpeg", "image/jpeg"},      {"gif", "image/gif"},
      {"webp", "image/webp"},      {"bmp", "image/bmp"},
      {"svg", "image/svg+xml"},    {"ico", "image/x-icon"},
      {"mp4", "video/mp4"},        {"webm", "video/webm"},
      {"mov", "video/quicktime"},  {"ogg", "video/ogg"},
      {"mkv", "video/x-matroska"}, {"mp3", "audio/mpeg"},
      {"flac", "audio/flac"},      {"wav", "audio/wav"},
      {"css", "text/css"},         {"js", "application/javascript"},
      {"json", "application/json"},{"html", "text/html; charset=utf-8"},
      {"txt", "text/plain; charset=utf-8"}, {"xml", "application/xml"},
      {"woff2", "font/woff2"},     {"ttf", "font/ttf"},
  };
  auto it = mimes.find(ext);
  return it == mimes.end() ? "application/octet-stream" : it->second;
}

std::string read_file_text(const fs::path &p) {
  std::ifstream ifs(p, std::ios::binary);
  if (!ifs) return {};
  return std::string((std::istreambuf_iterator<char>(ifs)),
                     std::istreambuf_iterator<char>());
}

bool write_file_bytes(const fs::path &p, const std::string &data) {
  std::error_code ec;
  if (p.has_parent_path()) fs::create_directories(p.parent_path(), ec);
  std::ofstream ofs(p, std::ios::binary | std::ios::trunc);
  if (!ofs) return false;
  ofs.write(data.data(), (std::streamsize)data.size());
  return (bool)ofs;
}

struct request {
  std::string method;
  std::string target;
  std::string path;
  std::string query;
  std::string body;
  std::unordered_map<std::string, std::string> headers;
};

bool send_all(SOCKET s, const char *data, size_t len) {
  size_t sent = 0;
  while (sent < len) {
    int n = ::send(s, data + sent, (int)std::min<size_t>(len - sent, 65536), 0);
    if (n <= 0) return false;
    sent += (size_t)n;
  }
  return true;
}

void send_response(SOCKET s, int status, const std::string &reason,
                   const std::string &content_type, const std::string &body,
                   const std::string &extra = "") {
  std::string hdr = "HTTP/1.1 " + std::to_string(status) + " " + reason +
                    "\r\nContent-Type: " + content_type +
                    "\r\nContent-Length: " + std::to_string(body.size()) +
                    "\r\nAccess-Control-Allow-Origin: *\r\n" +
                    "Cache-Control: no-store\r\n" + extra +
                    "Connection: close\r\n\r\n";
  send_all(s, hdr.data(), hdr.size());
  if (!body.empty()) send_all(s, body.data(), body.size());
}

void send_file(SOCKET s, const fs::path &file, const request &req) {
  std::error_code ec;
  if (!fs::is_regular_file(file, ec)) {
    send_response(s, 404, "Not Found", "text/plain", "not found");
    return;
  }
  uintmax_t size = fs::file_size(file, ec);
  if (ec) {
    send_response(s, 500, "Internal Server Error", "text/plain", "stat failed");
    return;
  }

  std::ifstream ifs(file, std::ios::binary);
  if (!ifs) {
    send_response(s, 500, "Internal Server Error", "text/plain", "open failed");
    return;
  }

  uintmax_t start = 0, end = size > 0 ? size - 1 : 0;
  bool range = false;
  auto rit = req.headers.find("range");
  if (rit != req.headers.end() && rit->second.rfind("bytes=", 0) == 0) {
    std::string spec = rit->second.substr(6);
    size_t dash = spec.find('-');
    if (dash != std::string::npos) {
      try {
        std::string a = spec.substr(0, dash), b = spec.substr(dash + 1);
        if (!a.empty()) start = std::stoull(a);
        if (!b.empty()) {
          end = std::stoull(b);
          if (start == 0 && dash == 0) {
            // suffix range: bytes=-N
            uintmax_t suffix = std::stoull(b);
            start = size > suffix ? size - suffix : 0;
            end = size > 0 ? size - 1 : 0;
          }
        }
        if (start <= end && start < size) {
          if (end >= size) end = size - 1;
          range = true;
        }
      } catch (...) {
        range = false;
      }
    }
  }

  uintmax_t length = range ? (end - start + 1) : size;
  std::string hdr = "HTTP/1.1 " + std::string(range ? "206 Partial Content" : "200 OK") +
                    "\r\nContent-Type: " + mime_type(to_utf8(file)) +
                    "\r\nContent-Length: " + std::to_string(length) +
                    "\r\nAccept-Ranges: bytes\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Cache-Control: no-cache\r\n";
  if (range) {
    hdr += "Content-Range: bytes " + std::to_string(start) + "-" +
           std::to_string(end) + "/" + std::to_string(size) + "\r\n";
  }
  hdr += "Connection: close\r\n\r\n";
  if (!send_all(s, hdr.data(), hdr.size())) return;

  if (range) ifs.seekg((std::streamoff)start);
  char buf[65536];
  uintmax_t remaining = length;
  while (remaining > 0 && ifs) {
    std::streamsize want = (std::streamsize)std::min<uintmax_t>(remaining, sizeof(buf));
    ifs.read(buf, want);
    std::streamsize got = ifs.gcount();
    if (got <= 0) break;
    if (!send_all(s, buf, (size_t)got)) return;
    remaining -= (uintmax_t)got;
  }
}

std::string g_api_key;
std::string g_base_url;
std::atomic<bool> g_running{false};
std::atomic<bool> g_ready{false};
std::mutex g_mounts_mutex;
std::unordered_map<std::string, fs::path> g_mounts;

std::string register_mount(const fs::path &p) {
  std::string token = rand_hex(16);
  {
    std::lock_guard lock(g_mounts_mutex);
    g_mounts[token] = p;
  }
  return g_base_url + "/" + token;
}

bool extract_zip(const fs::path &zip_path, const fs::path &dest) {
  std::error_code ec;
  fs::create_directories(dest, ec);
  wchar_t system32[MAX_PATH] = {};
  GetSystemDirectoryW(system32, MAX_PATH);
  fs::path tar_exe = fs::path(system32) / "tar.exe";
  std::wstring cmdline = L"\"" + tar_exe.wstring() + L"\" -xf \"" +
                         zip_path.wstring() + L"\" -C \"" + dest.wstring() + L"\"";

  STARTUPINFOW si{};
  si.cb = sizeof(si);
  si.dwFlags = STARTF_USESHOWWINDOW;
  si.wShowWindow = SW_HIDE;
  PROCESS_INFORMATION pi{};
  BOOL ok = CreateProcessW(tar_exe.c_str(), cmdline.data(), nullptr, nullptr,
                           FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
  if (!ok) return false;
  WaitForSingleObject(pi.hProcess, 60000);
  DWORD code = 1;
  GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);
  return code == 0;
}

std::unordered_map<std::string, std::string> load_bn_config() {
  std::unordered_map<std::string, std::string> cfg;
  auto raw = read_file_text(config::data_directory() / "betterncm_config.json");
  // Minimal flat JSON object parser: {"key":"value", ...}
  size_t i = raw.find('{');
  while (i != std::string::npos) {
    size_t k1 = raw.find('"', i + 1);
    if (k1 == std::string::npos) break;
    size_t k2 = raw.find('"', k1 + 1);
    size_t c = raw.find(':', k2 == std::string::npos ? k2 : k2 + 1);
    size_t v1 = raw.find('"', c == std::string::npos ? c : c + 1);
    if (k2 == std::string::npos || c == std::string::npos || v1 == std::string::npos) break;
    size_t v2 = raw.find('"', v1 + 1);
    if (v2 == std::string::npos) break;
    cfg[raw.substr(k1 + 1, k2 - k1 - 1)] = raw.substr(v1 + 1, v2 - v1 - 1);
    i = v2 + 1;
  }
  return cfg;
}

void save_bn_config(const std::unordered_map<std::string, std::string> &cfg) {
  std::string body = "{";
  bool first = true;
  for (const auto &[k, v] : cfg) {
    if (!first) body += ",";
    first = false;
    body += "\"" + json_escape(k) + "\":\"" + json_escape(v) + "\"";
  }
  body += "}";
  write_file_bytes(config::data_directory() / "betterncm_config.json", body);
}

std::string open_file_dialog(const std::string &filter_spec,
                             const std::string &initial_dir) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  // BetterNCM passes semicolon-separated globs like "*.png;*.jpg"
  std::wstring filter;
  if (!filter_spec.empty()) {
    std::wstring globs = utils::utf8_to_wstring(filter_spec);
    std::replace(globs.begin(), globs.end(), L';', L' ');
    filter = L"媒体文件 (" + globs + L")\0" + globs + L"\0所有文件 (*.*)\0*.*\0\0";
  } else {
    filter = L"所有文件 (*.*)\0*.*\0\0";
  }

  wchar_t file[MAX_PATH * 4] = {};
  OPENFILENAMEW ofn{};
  ofn.lStructSize = sizeof(ofn);
  ofn.hwndOwner = nullptr;
  ofn.lpstrFilter = filter.c_str();
  ofn.lpstrFile = file;
  ofn.nMaxFile = MAX_PATH * 4;
  if (!initial_dir.empty()) {
    std::wstring dir = utils::utf8_to_wstring(initial_dir);
    if (fs::is_directory(dir)) ofn.lpstrInitialDir = dir.c_str();
  }
  ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR;
  BOOL ok = GetOpenFileNameW(&ofn);
  CoUninitialize();
  return ok ? utils::wstring_to_utf8(file) : "";
}

void handle_static(SOCKET s, const request &req) {
  ELOGFMT(INFO, "[HTTP] STATIC {} {}", req.method, req.path);
  std::string token = req.path;
  if (!token.empty() && token[0] == '/') token.erase(0, 1);
  size_t slash = token.find('/');
  std::string key = slash == std::string::npos ? token : token.substr(0, slash);
  std::string sub = slash == std::string::npos ? "" : token.substr(slash + 1);

  fs::path base;
  {
    std::lock_guard lock(g_mounts_mutex);
    auto it = g_mounts.find(key);
    if (it == g_mounts.end()) {
      send_response(s, 404, "Not Found", "text/plain", "unknown mount");
      return;
    }
    base = it->second;
  }

  std::error_code ec;
  fs::path target = base;
  if (fs::is_directory(base, ec) && !sub.empty()) {
    // BetterNCM's BETTERNCM_FILES_PATH consumers build URLs by string
    // concatenation with Windows separators (pluginPath minus the data dir,
    // e.g. "\plugins\Foo\index.html"). Normalize backslashes and any leading
    // slashes so the join stays inside the mount instead of re-rooting.
    std::string rel = url_decode(sub);
    for (char &c : rel) c = c == '\\' ? '/' : c;
    size_t first = rel.find_first_not_of('/');
    rel = first == std::string::npos ? std::string() : rel.substr(first);
    if (!rel.empty()) target = base / from_utf8(rel);
  }
  fs::path canonical = fs::weakly_canonical(target, ec);
  fs::path canonical_base = fs::weakly_canonical(base, ec);
  std::string cb = to_utf8(canonical_base), ct = to_utf8(canonical);
  if (ec || (ct != cb && ct.rfind(cb + "\\", 0) != 0)) {
    send_response(s, 403, "Forbidden", "text/plain", "forbidden");
    return;
  }
  send_file(s, canonical, req);
}

void handle_api(SOCKET s, const request &req) {
  const std::string &p = req.path;
  const std::string &q = req.query;
  std::error_code ec;

  auto ok = [&](const std::string &body = "ok") {
    send_response(s, 200, "OK", "text/plain", body);
  };
  auto fail = [&](const std::string &msg) {
    send_response(s, 500, "Internal Server Error", "text/plain", msg);
  };

  if (p == "/api/fs/read_dir") {
    fs::path dir = resolve_path(query_param(q, "path"));
    std::string body = "[";
    bool first = true;
    for (const auto &entry : fs::directory_iterator(dir, ec)) {
      if (!first) body += ",";
      first = false;
      body += "\"" + json_escape(to_utf8(entry.path().filename())) + "\"";
    }
    if (ec) { fail(ec.message()); return; }
    send_response(s, 200, "OK", "application/json", body + "]");
    return;
  }
  if (p == "/api/fs/read_dir_with_details") {
    fs::path dir = resolve_path(query_param(q, "path"));
    std::string body = "[";
    bool first = true;
    for (const auto &entry : fs::directory_iterator(dir, ec)) {
      if (!first) body += ",";
      first = false;
      auto f = entry.path().filename();
      std::string type = "unknown";
      if (entry.is_directory(ec)) type = "directory";
      else if (entry.is_regular_file(ec)) type = "file";
      else if (entry.is_symlink(ec)) type = "symlink";
      WIN32_FILE_ATTRIBUTE_DATA fad{};
      bool have_fad = GetFileAttributesExW(entry.path().c_str(),
                                           GetFileExInfoStandard, &fad) != 0;
      DWORD attr = have_fad ? fad.dwFileAttributes : INVALID_FILE_ATTRIBUTES;
      long long size = have_fad && !(attr & FILE_ATTRIBUTE_DIRECTORY)
                           ? ((long long)fad.nFileSizeHigh << 32) | fad.nFileSizeLow
                           : 0;
      ULARGE_INTEGER ft{};
      ft.LowPart = fad.ftLastWriteTime.dwLowDateTime;
      ft.HighPart = fad.ftLastWriteTime.dwHighDateTime;
      long long mtime = have_fad
                            ? (long long)((ft.QuadPart - 116444736000000000ULL) / 10000000ULL)
                            : 0;
      body += "{\"path\":\"" + json_escape(to_utf8(entry.path())) +
              "\",\"name\":\"" + json_escape(to_utf8(f)) +
              "\",\"extension\":\"" + json_escape(to_utf8(entry.path().extension())) +
              "\",\"type\":\"" + type +
              "\",\"size\":" + std::to_string(size) +
              ",\"mtime\":" + std::to_string(mtime) +
              ",\"hidden\":" + ((attr & FILE_ATTRIBUTE_HIDDEN) ? "true" : "false") +
              ",\"system\":" + ((attr & FILE_ATTRIBUTE_SYSTEM) ? "true" : "false") + "}";
    }
    if (ec) { fail(ec.message()); return; }
    send_response(s, 200, "OK", "application/json", body + "]");
    return;
  }
  if (p == "/api/fs/read_file_text") {
    std::string body = read_file_text(resolve_path(query_param(q, "path")));
    send_response(s, 200, "OK", "text/plain; charset=utf-8", body);
    return;
  }
  if (p == "/api/fs/read_file") {
    send_file(s, resolve_path(query_param(q, "path")), req);
    return;
  }
  if (p == "/api/fs/get_properties") {
    fs::path target = resolve_path(query_param(q, "path"));
    std::string type = "unknown";
    if (fs::is_directory(target, ec)) type = "directory";
    else if (fs::is_regular_file(target, ec)) type = "file";
    else if (fs::is_symlink(target, ec)) type = "symlink";
    DWORD attr = GetFileAttributesW(target.c_str());
    long long size = fs::is_regular_file(target, ec) ? (long long)fs::file_size(target, ec) : 0;
    auto ft = fs::last_write_time(target, ec);
    // MSVC file_time_type is 100ns ticks since 1601-01-01 UTC.
    long long modified = ec ? 0 :
        (long long)(std::chrono::duration_cast<std::chrono::seconds>(
                        ft.time_since_epoch()).count() - 11644473600LL);
    std::string body = "{\"name\":\"" + json_escape(to_utf8(target.filename())) +
                       "\",\"path\":\"" + json_escape(to_utf8(target.parent_path())) +
                       "\",\"size\":" + std::to_string(size) +
                       ",\"type\":\"" + type +
                       "\",\"extension\":\"" + json_escape(to_utf8(target.extension())) +
                       "\",\"lastModified\":" + std::to_string(modified) +
                       ",\"hidden\":" + ((attr & FILE_ATTRIBUTE_HIDDEN) ? "true" : "false") +
                       ",\"system\":" + ((attr & FILE_ATTRIBUTE_SYSTEM) ? "true" : "false") + "}";
    send_response(s, 200, "OK", "application/json", body);
    return;
  }
  if (p == "/api/fs/get_disks") {
    std::string body = "[";
    bool first = true;
    DWORD drives = GetLogicalDrives();
    for (int i = 0; i < 26; ++i) {
      if (!(drives & (1u << i))) continue;
      wchar_t root[] = { (wchar_t)(L'A' + i), L':', L'\\', L'\0' };
      ULARGE_INTEGER avail, total, freeb;
      if (!GetDiskFreeSpaceExW(root, &avail, &total, &freeb)) continue;
      wchar_t label[MAX_PATH] = {};
      if (!GetVolumeInformationW(root, label, MAX_PATH, nullptr, nullptr, nullptr, nullptr, 0))
        label[0] = L'\0';
      if (!first) body += ",";
      first = false;
      body += "{\"disk\":\"" + std::string(1, (char)('A' + i)) + ":\",\"name\":\"" +
              json_escape(utils::wstring_to_utf8(label)) +
              "\",\"used\":" + std::to_string((long long)(total.QuadPart - freeb.QuadPart)) +
              ",\"size\":" + std::to_string((long long)total.QuadPart) + "}";
    }
    send_response(s, 200, "OK", "application/json", body + "]");
    return;
  }
  if (p == "/api/fs/get_libraries") {
    struct Folder { KNOWNFOLDERID id; const char *name; };
    static const Folder folders[] = {
      {FOLDERID_Desktop, "Desktop"}, {FOLDERID_Downloads, "Downloads"},
      {FOLDERID_Documents, "Documents"}, {FOLDERID_Pictures, "Pictures"},
      {FOLDERID_Music, "Music"}, {FOLDERID_Videos, "Videos"}
    };
    std::string body = "[";
    bool first = true;
    for (const auto &f : folders) {
      PWSTR path = nullptr;
      if (FAILED(SHGetKnownFolderPath(f.id, 0, nullptr, &path))) continue;
      std::string s = utils::wstring_to_utf8(path);
      CoTaskMemFree(path);
      if (!first) body += ",";
      first = false;
      body += "{\"name\":\"" + std::string(f.name) + "\",\"path\":\"" + json_escape(s) + "\"}";
    }
    send_response(s, 200, "OK", "application/json", body + "]");
    return;
  }
  if (p == "/api/fs/mount_file") {
    ok(register_mount(resolve_path(query_param(q, "path"))));
    return;
  }
  if (p == "/api/fs/mount_dir") {
    ok(register_mount(resolve_path(query_param(q, "path"))) + "/");
    return;
  }
  if (p == "/api/fs/exists") {
    bool exists = fs::exists(resolve_path(query_param(q, "path")), ec);
    send_response(s, 200, "OK", "application/json", exists ? "true" : "false");
    return;
  }
  if (p == "/api/fs/mkdir") {
    fs::create_directories(resolve_path(query_param(q, "path")), ec);
    if (ec) { fail(ec.message()); return; }
    ok();
    return;
  }
  if (p == "/api/fs/remove") {
    fs::remove_all(resolve_path(query_param(q, "path")), ec);
    if (ec) { fail(ec.message()); return; }
    ok();
    return;
  }
  if (p == "/api/fs/rename") {
    fs::rename(resolve_path(query_param(q, "path")),
               resolve_path(query_param(q, "dest")), ec);
    if (ec) { fail(ec.message()); return; }
    ok();
    return;
  }
  if (p == "/api/fs/unzip_file") {
    bool ret = extract_zip(resolve_path(query_param(q, "path")),
                           resolve_path(query_param(q, "dest")));
    ok(ret ? "0" : "1");
    return;
  }
  if (p == "/api/fs/write_file_text") {
    if (req.method != "POST") { fail("POST required"); return; }
    bool ret = write_file_bytes(resolve_path(query_param(q, "path")), req.body);
    if (!ret) { fail("write failed"); return; }
    ok();
    return;
  }
  if (p == "/api/fs/write_file") {
    if (req.method != "POST") { fail("POST required"); return; }
    std::string data = req.body;
    // Handle multipart/form-data from betterncm.fs.writeFile (FormData).
    auto ct = req.headers.find("content-type");
    if (ct != req.headers.end() && ct->second.rfind("multipart/form-data", 0) == 0) {
      auto boundary_pos = ct->second.find("boundary=");
      if (boundary_pos != std::string::npos) {
        std::string boundary = "--" + ct->second.substr(boundary_pos + 9);
        size_t start = req.body.find("\r\n\r\n");
        size_t end = req.body.rfind("\r\n" + boundary);
        if (start != std::string::npos && end != std::string::npos && end > start + 4) {
          data = req.body.substr(start + 4, end - (start + 4));
        }
      }
    }
    bool ret = write_file_bytes(resolve_path(query_param(q, "path")), data);
    if (!ret) { fail("write failed"); return; }
    ok();
    return;
  }

  if (p == "/api/debug") {
    std::string msg = query_param(q, "msg");
    std::string err = query_param(q, "err");
    std::string dom = query_param(q, "dom");
    if (!msg.empty()) ELOGFMT(INFO, "[DEBUG-PAGE] {}", msg);
    if (!err.empty()) ELOGFMT(INFO, "[DEBUG-PAGE-ERR] {}", err);
    if (!dom.empty()) {
      std::error_code ec;
      write_file_bytes(config::data_directory() / "skin_dom_dump.html", dom);
      ELOGFMT(INFO, "[DEBUG-PAGE] saved DOM dump ({} bytes)", dom.size());
    }
    ok();
    return;
  }
  if (p == "/api/app/datapath") { ok(to_utf8(config::data_directory())); return; }
  if (p == "/api/app/ncmpath") {
    ok(to_utf8(utils::current_executable_path().parent_path()));
    return;
  }
  if (p == "/api/app/version") { ok("1.3.4"); return; }
  if (p == "/api/app/read_config") {
    auto cfg = load_bn_config();
    std::string key = query_param(q, "key");
    auto it = cfg.find(key);
    ok(it == cfg.end() ? query_param(q, "default") : it->second);
    return;
  }
  if (p == "/api/app/write_config") {
    auto cfg = load_bn_config();
    cfg[query_param(q, "key")] = query_param(q, "value");
    save_bn_config(cfg);
    ok();
    return;
  }
  if (p == "/api/app/exec") {
    // BetterNCM-compatible exec: spawn the command detached with no console
    // window and report the new PID. Callers (HideLyric daemon, InfLink RPC
    // launcher, taskbar_lyrics_extension font probe) only check truthiness.
    std::wstring wcmd = utils::utf8_to_wstring(query_param(q, "cmd"));
    if (wcmd.empty()) { fail("empty command"); return; }
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi{};
    BOOL created = CreateProcessW(nullptr, wcmd.data(), nullptr, nullptr, FALSE,
                                  CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    if (!created) {
      ELOGFMT(WARN, "[EXEC] failed err={} cmd={}", GetLastError(),
              utils::wstring_to_utf8(wcmd).substr(0, 500));
      fail("CreateProcess failed (" + std::to_string(GetLastError()) + ")");
      return;
    }
    ELOGFMT(INFO, "[EXEC] pid={} cmd={}", pi.dwProcessId,
            utils::wstring_to_utf8(wcmd).substr(0, 500));
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    ok(std::to_string(pi.dwProcessId));
    return;
  }
  if (p == "/api/app/open_url") {
    // Open a URL in the user's default browser via ShellExecute. The embedded
    // CEF 72 page has no popup/window-open handling, so external plugin
    // sources and marketplace links must go through the host process.
    std::wstring url = utils::utf8_to_wstring(query_param(q, "url"));
    if (url.empty() || (url.rfind(L"http://", 0) != 0 && url.rfind(L"https://", 0) != 0)) {
      fail("unsupported url scheme");
      return;
    }
    // Strip control characters so the shell handler cannot be coaxed into
    // executing a command string instead of a plain URL.
    for (auto &ch : url) {
      if (ch <= L' ' || ch == L'"' || ch == L'\'') ch = L' ';
    }
    HINSTANCE h = ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    if (reinterpret_cast<INT_PTR>(h) <= 32) {
      ELOGFMT(WARN, "[OPEN_URL] ShellExecute failed err={}", reinterpret_cast<INT_PTR>(h));
      fail("ShellExecute failed");
      return;
    }
    ELOGFMT(INFO, "[OPEN_URL] {} opened", utils::wstring_to_utf8(url));
    ok();
    return;
  }
  if (p == "/api/app/open_file_dialog") {
    ok(open_file_dialog(query_param(q, "filter"), query_param(q, "initialDir")));
    return;
  }
  if (p == "/api/app/is_light_theme") {
    DWORD light = 0;
    HKEY key = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER,
                      L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
                      0, KEY_READ, &key) == ERROR_SUCCESS) {
      DWORD sz = sizeof(light);
      RegQueryValueExW(key, L"AppsUseLightTheme", nullptr, nullptr,
                       (LPBYTE)&light, &sz);
      RegCloseKey(key);
    }
    send_response(s, 200, "OK", "application/json", light ? "true" : "false");
    return;
  }
  if (p == "/api/app/get_win_position") {
    HWND hwnd = FindWindowW(L"OrpheusBrowserHost", nullptr);
    RECT r{};
    if (hwnd) GetWindowRect(hwnd, &r);
    send_response(s, 200, "OK", "application/json",
                  "{\"x\":" + std::to_string(r.left) +
                  ",\"y\":" + std::to_string(r.top) + "}");
    return;
  }
  if (p == "/api/app/reload_plugin" || p == "/api/app/show_console") {
    ok();
    return;
  }

  send_response(s, 404, "Not Found", "text/plain", "unknown api");
}

void handle_client(SOCKET client) {
  int timeout = 10000;
  setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, (const char *)&timeout, sizeof(timeout));
  setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, (const char *)&timeout, sizeof(timeout));

  std::string buf;
  char tmp[8192];
  size_t header_end = std::string::npos;
  while (header_end == std::string::npos && buf.size() < 65536) {
    int n = ::recv(client, tmp, sizeof(tmp), 0);
    if (n <= 0) { closesocket(client); return; }
    buf.append(tmp, (size_t)n);
    header_end = buf.find("\r\n\r\n");
  }
  if (header_end == std::string::npos) { closesocket(client); return; }

  request req;
  std::istringstream head(buf.substr(0, header_end));
  std::string line;
  std::getline(head, line);
  {
    std::istringstream rl(line);
    rl >> req.method >> req.target;
  }
  size_t qpos = req.target.find('?');
  req.path = qpos == std::string::npos ? req.target : req.target.substr(0, qpos);
  req.query = qpos == std::string::npos ? "" : req.target.substr(qpos + 1);

  while (std::getline(head, line)) {
    size_t colon = line.find(':');
    if (colon == std::string::npos) continue;
    std::string k = line.substr(0, colon), v = line.substr(colon + 1);
    for (char &c : k) c = (char)std::tolower((unsigned char)c);
    v.erase(0, v.find_first_not_of(" \t"));
    while (!v.empty() && (v.back() == '\r' || v.back() == ' ')) v.pop_back();
    req.headers[k] = v;
  }

  size_t body_start = header_end + 4;
  size_t content_length = 0;
  auto cl = req.headers.find("content-length");
  if (cl != req.headers.end()) {
    try { content_length = std::stoull(cl->second); } catch (...) {}
  }
  req.body = buf.substr(body_start);
  while (req.body.size() < content_length && req.body.size() < (64ull << 20)) {
    int n = ::recv(client, tmp, sizeof(tmp), 0);
    if (n <= 0) break;
    req.body.append(tmp, (size_t)n);
  }

  if (req.method == "OPTIONS") {
    send_response(client, 200, "OK", "text/plain", "",
                  "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
                  "Access-Control-Allow-Headers: BETTERNCM_API_KEY, Content-Type\r\n"
                  "Access-Control-Max-Age: 86400\r\n");
    closesocket(client);
    return;
  }
  if (req.path.rfind("/api/", 0) == 0) {
    if (req.path == "/api/debug") {
      handle_api(client, req);
      closesocket(client);
      return;
    }
    std::string supplied = req.headers.count("betterncm_api_key")
                               ? req.headers["betterncm_api_key"]
                               : query_param(req.query, "_api_key");
    if (supplied != g_api_key) {
      send_response(client, 403, "Forbidden", "text/plain", "invalid api key");
      closesocket(client);
      return;
    }
    ELOGFMT(INFO, "[HTTP] {} {}", req.method, req.path);
    handle_api(client, req);
  } else {
    handle_static(client, req);
  }
  closesocket(client);
}

void server_thread() {
  WSADATA wsa;
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
    ELOGFMT(ERROR, "[HTTP] WSAStartup failed");
    return;
  }

  SOCKET listen_sock = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (listen_sock == INVALID_SOCKET) {
    ELOGFMT(ERROR, "[HTTP] socket failed");
    WSACleanup();
    return;
  }

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  addr.sin_port = 0;
  if (::bind(listen_sock, (sockaddr *)&addr, sizeof(addr)) == SOCKET_ERROR) {
    ELOGFMT(ERROR, "[HTTP] bind failed: {}", WSAGetLastError());
    closesocket(listen_sock);
    WSACleanup();
    return;
  }
  int len = sizeof(addr);
  if (::getsockname(listen_sock, (sockaddr *)&addr, &len) != 0) {
    closesocket(listen_sock);
    WSACleanup();
    return;
  }
  if (::listen(listen_sock, SOMAXCONN) == SOCKET_ERROR) {
    closesocket(listen_sock);
    WSACleanup();
    return;
  }

  g_api_key = rand_hex(16);
  g_base_url = "http://127.0.0.1:" + std::to_string(ntohs(addr.sin_port));
  fs::path runtime_dir = config::data_directory() / "plugins_runtime";
  std::error_code ec;
  fs::create_directories(runtime_dir, ec);
  std::string static_url = register_mount(runtime_dir) + "/";
  std::string api_json = "{\"base\":\"" + g_base_url + "\",\"key\":\"" + g_api_key +
                         "\",\"static\":\"" + static_url + "\"}";
  write_file_bytes(config::data_directory() / "api.json", api_json);
  g_ready.store(true);
  ELOGFMT(INFO, "[HTTP] BetterNCM-compatible fs bridge listening at {}", g_base_url);

  while (true) {
    SOCKET client = ::accept(listen_sock, nullptr, nullptr);
    if (client == INVALID_SOCKET) break;
    std::thread(handle_client, client).detach();
  }
  closesocket(listen_sock);
  WSACleanup();
}

} // namespace

void start_fs_server() {
  if (g_running.exchange(true)) return;
  // Only one renderer hosts the bridge. The mutex is released by the OS if
  // that process exits, letting another renderer take over with a new port.
  HANDLE mutex = CreateMutexW(nullptr, FALSE, L"Local\\ChromaticCloudFsBridge");
  if (!mutex) return;
  if (GetLastError() == ERROR_ALREADY_EXISTS) {
    CloseHandle(mutex);
    return;
  }
  std::thread(server_thread).detach();
  for (int i = 0; i < 100 && !g_ready.load(); ++i) Sleep(10);
}

} // namespace chromatic::http
