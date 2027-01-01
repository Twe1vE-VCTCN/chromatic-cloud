#include <algorithm>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <print>
#include <ranges>
#include <string>
#include <thread>

#include "blook/blook.h"

#include "config.h"
#include "context.h"
#include "hooks/icon_patch.h"
#include "ylt/easylog.hpp"

#include "utils.h"

#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include "Windows.h"

namespace chromatic {
int main() {
  easylog::init_log(easylog::Severity::INFO, "", false, false);

  easylog::add_appender(
      [](std::string_view msg) { OutputDebugStringA(msg.data()); });

  auto log_path = config::data_directory() / "ChromaticCloud.log";
  easylog::add_appender([log_path](std::string_view msg) {
    static std::mutex mtx;
    std::lock_guard<std::mutex> lock(mtx);
    std::ofstream ofs(log_path, std::ios::app);
    if (ofs) ofs << msg;
  });

  // Patch taskbar/Alt-Tab window icons and the tray icon early, before the
  // host UI (and its notification-area icon) is created. Logging is already
  // configured at this point.
  hooks::install_icon_patch();

  context::init_singleton();
  return 0;
}

} // namespace chromatic

static DWORD WINAPI init_thread(LPVOID) {
  // Let DllMain return and release the loader lock before heavy work
  // (symbol scanning on 100+ MB CEF modules can take seconds).
  Sleep(50);
  chromatic::main();
  return 0;
}

int APIENTRY DllMain(HINSTANCE hInstance, DWORD fdwReason, LPVOID lpvReserved) {
  switch (fdwReason) {
  case DLL_PROCESS_ATTACH: {
    DisableThreadLibraryCalls(hInstance);
    auto cmdline = std::string(GetCommandLineA());

    if (cmdline.contains("--type=gpu")) {
      return 1; // Skip if this is a gpu process
    }

    HANDLE th = CreateThread(nullptr, 0, init_thread, nullptr, 0, nullptr);
    if (th) CloseHandle(th);
    break;
  }
  }
  return 1;
}