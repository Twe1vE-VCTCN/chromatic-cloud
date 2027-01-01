#include "icon_patch.h"

#include "blook/blook.h"
#include "ylt/easylog.hpp"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <Windows.h>
#include <shellapi.h>

#include <atomic>
#include <filesystem>
#include <string>
#include <thread>

namespace chromatic::hooks {
namespace {

std::atomic<HICON> g_icon_big{nullptr};
std::atomic<HICON> g_icon_small{nullptr};
std::shared_ptr<blook::InlineHook> g_notify_hook;

// Locate "Chromatic Cloud.exe" next to this DLL and extract its embedded icon.
bool load_brand_icons() {
  if (g_icon_big.load()) return true;
  HMODULE self = nullptr;
  if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                              GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                          reinterpret_cast<LPCWSTR>(&load_brand_icons), &self)) {
    return false;
  }
  wchar_t dll_path[MAX_PATH]{};
  if (!GetModuleFileNameW(self, dll_path, MAX_PATH)) return false;
  auto dir = std::filesystem::path(dll_path).parent_path();
  const std::filesystem::path candidates[] = {
      dir / L"Chromatic Cloud.exe",
      dir / L"launcher" / L".." / L"Chromatic Cloud.exe",
      dir / L"ChromaticCloudLoader.exe",
  };
  for (const auto &exe : candidates) {
    std::error_code ec;
    if (!std::filesystem::exists(exe, ec)) continue;
    HICON big = nullptr, small = nullptr;
    if (ExtractIconExW(exe.c_str(), 0, &big, &small, 1) > 0 &&
        (big || small)) {
      if (big && !small) small = big;
      if (small && !big) big = small;
      g_icon_big.store(big);
      g_icon_small.store(small);
      ELOGFMT(INFO, "Icon patch: loaded brand icon from {}",
              exe.string());
      return true;
    }
  }
  ELOGFMT(WARN, "Icon patch: Chromatic Cloud.exe icon not found next to DLL");
  return false;
}

void apply_window_icon(HWND hwnd, int type, HICON icon) {
  if (!icon) return;
  DWORD_PTR res = 0;
  auto cur = SendMessageTimeoutW(hwnd, WM_GETICON, type, 0, SMTO_ABORTIFHUNG,
                                 100, &res)
                 ? reinterpret_cast<HICON>(res)
                 : nullptr;
  if (cur == icon) return;
  // Persist on the window class so later windows of the same class inherit
  // the Chromatic Cloud icon, then override the existing window immediately.
  SetClassLongPtrW(hwnd, type == ICON_BIG ? GCLP_HICON : GCLP_HICONSM,
                   reinterpret_cast<LONG_PTR>(icon));
  SendMessageTimeoutW(hwnd, WM_SETICON, type, reinterpret_cast<LPARAM>(icon),
                      SMTO_ABORTIFHUNG, 100, &res);
}

BOOL CALLBACK enum_top_level_proc(HWND hwnd, LPARAM lparam) {
  DWORD pid = 0;
  GetWindowThreadProcessId(hwnd, &pid);
  if (pid != static_cast<DWORD>(lparam)) return TRUE;
  if (!IsWindowVisible(hwnd)) return TRUE;
  apply_window_icon(hwnd, ICON_BIG, g_icon_big.load());
  apply_window_icon(hwnd, ICON_SMALL, g_icon_small.load());
  return TRUE;
}

void patch_process_windows() {
  EnumWindows(&enum_top_level_proc,
              static_cast<LPARAM>(GetCurrentProcessId()));
}

// cloudmusic.dll calls Shell_NotifyIconW in the main process. Rewrite the
// NOTIFYICONDATA icon handle so the tray icon is Chromatic Cloud's as well.
BOOL WINAPI hook_shell_notify_icon_w(DWORD message, PNOTIFYICONDATAW data) {
  auto call_trampoline = [](DWORD msg, PNOTIFYICONDATAW d) -> BOOL {
    return g_notify_hook
        ->trampoline_t<BOOL(DWORD, PNOTIFYICONDATAW)>()(msg, d);
  };
  HICON icon = g_icon_small.load();
  if (!icon) icon = g_icon_big.load();
  if (data && icon && (data->uFlags & NIF_ICON) && data->hIcon &&
      data->hIcon != icon) {
    NOTIFYICONDATAW copy = *data;
    copy.hIcon = icon;
    return call_trampoline(message, &copy);
  }
  return call_trampoline(message, data);
}

void install_tray_hook() {
  if (g_notify_hook) return;
  LoadLibraryW(L"shell32.dll");
  auto shell32 = blook::Process::self()->module("shell32.dll");
  if (!shell32) {
    ELOGFMT(WARN, "Icon patch: shell32.dll not found");
    return;
  }
  auto proc = shell32.value()->exports("Shell_NotifyIconW");
  if (!proc) {
    ELOGFMT(WARN, "Icon patch: Shell_NotifyIconW export not found");
    return;
  }
  g_notify_hook = proc->inline_hook();
  if (!g_notify_hook) {
    ELOGFMT(WARN, "Icon patch: failed to create Shell_NotifyIconW hook");
    return;
  }
  g_notify_hook->install(&hook_shell_notify_icon_w);
  ELOGFMT(INFO, "Icon patch: tray icon hook installed");
}

} // namespace

void install_icon_patch() {
  static std::atomic_bool started{false};
  if (started.exchange(true)) return;

  // Renderer/GPU subprocesses do not own taskbar windows or the tray icon;
  // only patch processes that can show UI (main and helper processes).
  auto cmdline = std::wstring(GetCommandLineW());
  if (cmdline.find(L"--type=renderer") != std::wstring::npos ||
      cmdline.find(L"--type=gpu") != std::wstring::npos) {
    return;
  }
  if (!load_brand_icons()) return;

  patch_process_windows();
  install_tray_hook();

  std::thread([] {
    // Windows can be created or re-iconed (Theme/DPI changes) after startup;
    // keep watching new top-level windows of this process at a low cadence.
    for (int i = 0; i < 120; ++i) {
      Sleep(250);
      patch_process_windows();
    }
    for (;;) {
      Sleep(2000);
      patch_process_windows();
    }
  }).detach();
}

} // namespace chromatic::hooks
