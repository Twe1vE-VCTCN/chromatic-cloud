#include "binding_types.h"
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <list>

#include "breeze-js/quickjspp.hpp"
#include "ylt/easylog.hpp"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include "Windows.h"

#include "../../config.h"
#include "../../context.h"
#include "../../utils.h"

std::list<std::function<std::string(std::string)>>
    blink_parse_html_manipulators;
namespace chromatic::js {
void chrome::blink::add_blink_parse_html_manipulator(
    std::function<std::string(std::string)> manipulator) {

  blink_parse_html_manipulators.push_back([manipulator](std::string ctx) {
    try {
      return manipulator(ctx);
    } catch (const std::exception &e) {
      ELOGFMT(ERROR, "Exception in blink parse HTML manipulator: {}", e.what());
      return std::string();
    } catch (...) {
      ELOGFMT(ERROR, "Unknown exception in blink parse HTML manipulator");
      return std::string();
    }
  });
}
void infra::log(qjs::rest<std::string> msg) {
  std::string log_msg;
  for (const auto &m : msg) {
    log_msg += m + " ";
  }
  if (!log_msg.empty()) log_msg.pop_back();

  ELOGFMT(INFO, "{}", log_msg);
}

namespace {
std::filesystem::path to_path(const std::string &utf8) {
  return std::filesystem::path(chromatic::utils::utf8_to_wstring(utf8));
}
std::string to_utf8(const std::filesystem::path &p) {
  return chromatic::utils::wstring_to_utf8(p.wstring());
}
} // namespace

std::string fs::data_dir() { return to_utf8(config::data_directory()); }

std::string fs::exe_dir() {
  return to_utf8(utils::current_executable_path().parent_path());
}

std::optional<std::string> fs::read_text(const std::string &path) {
  std::ifstream ifs(to_path(path), std::ios::binary);
  if (!ifs) return std::nullopt;
  return std::string((std::istreambuf_iterator<char>(ifs)),
                     std::istreambuf_iterator<char>());
}

bool fs::write_text(const std::string &path, const std::string &content) {
  auto p = to_path(path);
  if (p.has_parent_path()) {
    std::error_code ec;
    std::filesystem::create_directories(p.parent_path(), ec);
  }
  std::ofstream ofs(p, std::ios::binary | std::ios::trunc);
  if (!ofs) return false;
  ofs.write(content.data(), content.size());
  return ofs.good();
}

bool fs::exists(const std::string &path) {
  std::error_code ec;
  return std::filesystem::exists(to_path(path), ec);
}

bool fs::is_dir(const std::string &path) {
  std::error_code ec;
  return std::filesystem::is_directory(to_path(path), ec);
}

int64_t fs::file_size(const std::string &path) {
  std::error_code ec;
  auto sz = std::filesystem::file_size(to_path(path), ec);
  return ec ? -1 : (int64_t)sz;
}

std::vector<std::string> fs::list(const std::string &path) {
  std::vector<std::string> res;
  std::error_code ec;
  auto p = to_path(path);
  if (!std::filesystem::is_directory(p, ec)) return res;
  for (const auto &entry : std::filesystem::directory_iterator(p, ec)) {
    res.push_back(to_utf8(entry.path().filename()));
  }
  std::sort(res.begin(), res.end());
  return res;
}

bool fs::create_dir(const std::string &path) {
  std::error_code ec;
  std::filesystem::create_directories(to_path(path), ec);
  return !ec;
}

bool fs::remove(const std::string &path) {
  std::error_code ec;
  auto p = to_path(path);
  auto n = std::filesystem::remove_all(p, ec);
  return !ec && n > 0;
}

bool fs::extract_zip(const std::string &zip_path,
                     const std::string &dest_dir) {
  // Use the Windows built-in bsdtar (System32\tar.exe) to extract .plugin
  // ZIP archives without adding zlib or another third-party dependency.
  wchar_t sysroot[MAX_PATH] = {};
  if (!GetEnvironmentVariableW(L"SystemRoot", sysroot, MAX_PATH)) return false;
  std::wstring tar_exe = std::wstring(sysroot) + L"\\System32\\tar.exe";
  std::wstring cmd = L"\"" + tar_exe + L"\" -xf \"" +
                     utils::utf8_to_wstring(zip_path) + L"\" -C \"" +
                     utils::utf8_to_wstring(dest_dir) + L"\"";

  STARTUPINFOW si = {};
  si.cb = sizeof(si);
  PROCESS_INFORMATION pi = {};
  BOOL ok = CreateProcessW(tar_exe.c_str(), cmd.data(), nullptr, nullptr, FALSE,
                           CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
  if (!ok) {
    ELOGFMT(WARN, "fs.extract_zip: CreateProcessW failed for {}", zip_path);
    return false;
  }
  DWORD wait = WaitForSingleObject(pi.hProcess, 15000);
  DWORD code = 1;
  if (wait == WAIT_OBJECT_0) GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);
  if (wait != WAIT_OBJECT_0 || code != 0) {
    ELOGFMT(WARN, "fs.extract_zip: extraction failed (wait={}, code={}) for {}",
            wait, code, zip_path);
    return false;
  }
  return true;
}
} // namespace chromatic::js
