#include "blink_parse_html_manipulator.h"

#include "../context.h"
#include "../utils.h"
#include "blook/function.h"
#include "ylt/easylog.hpp"
#include <chrono>
#include <cstdlib>
#include <debugapi.h>
#include <fstream>
#include <future>
#include <iterator>
#include <string>
#include <thread>

#include "blook/blook.h"
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include "Windows.h"

#include "../script/bindings/binding_types.h"

extern std::list<std::function<std::string(std::string)>>
    blink_parse_html_manipulators;

namespace chromatic {
struct BlinkHTMLData {
  const std::span<char> &data;
  std::optional<std::vector<char>> replacement;
};

struct BlinkUtilSpan {
  char *data;
  size_t size;
};

// Fast scan for RIP-relative references to a target address in x64 .text.
// blook's find_xref disassembles the whole range, which takes minutes on
// 100+ MB CEF modules such as libcef.dll.
static std::optional<blook::Pointer>
fast_find_xref(blook::MemoryRange &text, blook::Pointer target) {
  auto bytes = text.try_read(nullptr, text.size());
  if (!bytes) return {};
  const uintptr_t target_va = (uintptr_t)target.data();
  const uintptr_t text_va = (uintptr_t)text.data();
  const size_t n = bytes->size();
  const uint8_t *p = bytes->data();
  // RIP-relative LEA in MSVC x64 is 48/4C 8D /r with modrm & 0xC7 == 0x05.
  // A single 16-bit compare per byte cuts cold-start scanning of 128 MB .text
  // from ~650 ms down to ~50 ms, so the hook lands before the first document
  // is parsed.
  for (size_t i = 0; i + 7 <= n; ++i) {
    uint16_t w;
    std::memcpy(&w, p + i, sizeof(w));
    if (w != 0x8d48 && w != 0x8d4c) continue;
    if ((p[i + 2] & 0xc7) != 0x05) continue;
    int32_t disp = 0;
    std::memcpy(&disp, p + i + 3, sizeof(disp));
    if (text_va + i + 7 + (int64_t)disp == target_va) {
      return text.add(i);
    }
  }
  return {};
}

// Read the cached symbol directly from disk, avoiding a ~200 ms IPC round trip
// through the main process during early renderer startup.
static std::optional<std::pair<size_t, int32_t>>
read_local_symbol(const std::string &name) {
  auto path = config::data_directory() / "symbols.json";
  std::ifstream ifs(path, std::ios::binary);
  if (!ifs) return {};
  std::string s((std::istreambuf_iterator<char>(ifs)),
                std::istreambuf_iterator<char>());
  auto pos = s.find(name);
  if (pos == std::string::npos) return {};
  pos = s.find('[', pos);
  if (pos == std::string::npos) return {};
  char *end = nullptr;
  unsigned long long off = std::strtoull(s.c_str() + pos + 1, &end, 10);
  if (!end || *end != ',') return {};
  long crc = std::strtol(end + 1, &end, 10);
  return std::pair<size_t, int32_t>{(size_t)off, (int32_t)crc};
}

void blink_parse_html_manipulator::install() {
  if (context::current->type.chrome_type != context::process_type::renderer ||
      !context::current->type.chrome_module) {
    return;
  }

  ELOGFMT(INFO, "BlinkParseHTMLManipulator: Checking for cached symbol "
                "HTMLParser__AppendBytes");

  auto &chrome = context::current->type.chrome_module;

  auto rdata = chrome->section(".rdata").value();
  auto text = chrome->section(".text").value();

  auto crc32 = text.crc32();

  static std::optional<blook::Function> HTMLParser__AppendBytes = {};
  auto res = read_local_symbol("HTMLParser__AppendBytes");
  if (res && res->second != crc32) res.reset();
  // Only fall back to IPC when a cache existed but was invalid; on a clean
  // first run the main process has no symbol either, and waiting costs ~200ms.
  if (!res && std::filesystem::exists(config::data_directory() /
                                      "symbols.json")) {
    res = context::current->process_ipc
              .call_and_poll<std::pair<size_t, int32_t>>(
                  "get_symbol", std::string("HTMLParser__AppendBytes"));
    if (res && res->second != crc32) res.reset();
  }
  if (res && res->first != 0 && res->second == crc32) {
    HTMLParser__AppendBytes = text.add(res->first).as_function();
    ELOGFMT(INFO,
            "BlinkParseHTMLManipulator: Using cached symbol "
            "HTMLParser__AppendBytes at {}",
            HTMLParser__AppendBytes->data());
  } else {
    auto appendBytesText = rdata.find_one("HTMLDocumentParser::appendBytes");
    if (!appendBytesText) {
      ELOGFMT(WARN,
              "BlinkParseHTMLManipulator: HTMLDocumentParser::appendBytes not "
              "found in rdata section");
      return;
    }

    ELOGFMT(INFO,
            "BlinkParseHTMLManipulator: Found HTMLDocumentParser::appendBytes "
            "string at {} in rdata section",
            appendBytesText.value().data());

    auto xref = fast_find_xref(text, appendBytesText.value());
    if (!xref) xref = text.find_xref(appendBytesText.value());

    if (!xref) {
      ELOGFMT(WARN,
              "BlinkParseHTMLManipulator: HTMLDocumentParser::appendBytes xref "
              "not found in text section");
      return;
    }

    ELOGFMT(INFO,
            "BlinkParseHTMLManipulator: Found HTMLDocumentParser::appendBytes "
            "function at {} in text section",
            xref->data());

    // Resolve the exact function entry from the x64 exception table (.pdata).
    // Scanning upwards for {0x56, 0x57} can land inside the callee-saved
    // prologue (e.g. CEF 72: 41 57 41 56 41 55 41 54 56 57 55 53 ...).
    ULONG64 image_base = 0;
    PRUNTIME_FUNCTION rf =
        RtlLookupFunctionEntry((ULONG64)xref->data(), &image_base, nullptr);
    if (rf && image_base != 0) {
      size_t entry_offset =
          (size_t)((image_base + rf->BeginAddress) - (ULONG64)text.data());
      HTMLParser__AppendBytes = text.add(entry_offset).as_function();
      ELOGFMT(INFO,
              "BlinkParseHTMLManipulator: Resolved exact function entry via "
              ".pdata at {}",
              HTMLParser__AppendBytes->data());
    } else {
      HTMLParser__AppendBytes =
          xref->find_upwards({0x56, 0x57}).value().as_function();
    }

    size_t offset =
        (size_t)(HTMLParser__AppendBytes->pointer() - text).data();
    {
      std::ofstream ofs(config::data_directory() / "symbols.json",
                        std::ios::binary | std::ios::trunc);
      if (ofs) {
        ofs << "{\"HTMLParser__AppendBytes\":[" << offset << ","
            << (int32_t)crc32 << "]}";
      }
    }
    context::current->process_ipc
        .call<bool, std::pair<std::string, std::pair<size_t, int32_t>>>(
            "set_symbol",
            std::pair(std::string("HTMLParser__AppendBytes"),
                      std::pair(offset, crc32)));
  }

  static auto HTMLParser__AppendBytes_Hook =
      HTMLParser__AppendBytes->inline_hook();

  const auto pFunc = (uint8_t *)HTMLParser__AppendBytes->data();

  // CEF 72 (MSVC x64) uses "41 57 41 56 41 55 41 54 56 57 55 53 ...",
  // older Chromium uses "56 57 53 ...", both take (self, data*, size_t).
  bool older_prologue =
      (pFunc[0] == 0x56 && pFunc[1] == 0x57 &&
       (pFunc[2] == 0x53 || pFunc[2] == 0x55)) ||
      (pFunc[0] == 0x41 && pFunc[1] == 0x57 && pFunc[2] == 0x41 &&
       pFunc[3] == 0x56);
  if (older_prologue) {
    ELOGFMT(INFO, "BlinkParseHTMLManipulator: Using older function signature");
    HTMLParser__AppendBytes_Hook->install(+[](void *self, uint8_t *data,
                                              size_t size) {
      ELOGFMT(DEBUG, "BlinkParseHTMLManipulator: Hook called with {} bytes",
              size);
      auto span_data = std::span<char>(reinterpret_cast<char *>(data), size);
      std::vector<std::shared_ptr<std::any>> contexts;
      BlinkHTMLData html_data{.data = span_data, .replacement = {}};

      auto res = context::current->process_ipc.call_and_poll<std::string>(
          "on_blink_parse_html_manipulate",
          std::string(html_data.data.data(), html_data.data.size()));

      if (res.has_value() &&
          res.value() !=
              std::string_view(html_data.data.data(), html_data.data.size())) {
        ELOGFMT(
            DEBUG,
            "BlinkParseHTMLManipulator: HTML content modified, new size: {}",
            res.value().size());
        html_data.replacement =
            std::vector<char>(res.value().begin(), res.value().end());
      }

      auto ret = html_data.replacement.has_value()
                     ? HTMLParser__AppendBytes_Hook->call_trampoline<void *>(
                           self, html_data.replacement->data(),
                           html_data.replacement->size())
                     : HTMLParser__AppendBytes_Hook->call_trampoline<void *>(
                           self, data, size);
      return ret;
    });
  } else {
    ELOGFMT(INFO, "BlinkParseHTMLManipulator: Using newer function signature");
    HTMLParser__AppendBytes_Hook->install(+[](void *self, BlinkUtilSpan &data) {
      ELOGFMT(DEBUG, "BlinkParseHTMLManipulator: Hook called with {} bytes",
              data.size);
      auto span_data =
          std::span<char>(reinterpret_cast<char *>(data.data), data.size);
      std::vector<std::shared_ptr<std::any>> contexts;
      BlinkHTMLData html_data{.data = span_data, .replacement = {}};

      auto html = std::string(html_data.data.data(), html_data.data.size());
      if (auto res = context::current->process_ipc
                         .call<std::string, std::string>(
                             "on_blink_parse_html_manipulate", html)
                         .get();
          res != html) {
        ELOGFMT(
            DEBUG,
            "BlinkParseHTMLManipulator: HTML content modified, new size: {}",
            res.size());
        html_data.replacement = std::vector<char>(res.begin(), res.end());
      }

      auto blink_span =
          html_data.replacement.has_value()
              ? BlinkUtilSpan{reinterpret_cast<char *>(
                                  html_data.replacement->data()),
                              html_data.replacement->size()}
              : BlinkUtilSpan{reinterpret_cast<char *>(span_data.data()),
                              span_data.size()};

      auto ret = HTMLParser__AppendBytes_Hook->call_trampoline<void *>(
          self, blink_span);
      return ret;
    });
  }

  context::current->process_ipc.add_call_handler<bool>(
      "is_blink_parse_html_manipulator_available", []() { return true; });

  ELOGFMT(INFO,
          "BlinkParseHTMLManipulator: Installation completed successfully");
}

bool blink_parse_html_manipulator::is_available() {
  auto result = context::current->process_ipc.call<bool>(
      "is_blink_parse_html_manipulator_available");
  if (result.valid() && result.wait_for(std::chrono::milliseconds(20)) ==
                            std::future_status::ready) {
    return true;
  } else {
    ELOGFMT(
        DEBUG,
        "BlinkParseHTMLManipulator: Availability check failed or timed out");
    return false;
  }
}

void blink_parse_html_manipulator::register_js() {
  ELOGFMT(INFO, "BlinkParseHTMLManipulator: Registering JavaScript handlers");

  context::current->process_ipc.add_call_handler<
      std::string,
      std::string>("on_blink_parse_html_manipulate", [](const std::string
                                                            &_html) {
    auto html = _html;
    size_t manipulator_count = 0;

    for (auto &manipulator : blink_parse_html_manipulators) {
      try {
        if (auto res = manipulator(html); !res.empty()) {
          html = res;
        }
      } catch (const std::exception &e) {
        ELOGFMT(ERROR,
                "BlinkParseHTMLManipulator: Exception in manipulator {}: {}",
                manipulator_count, e.what());
      } catch (...) {
        ELOGFMT(
            ERROR,
            "BlinkParseHTMLManipulator: Unknown exception in manipulator {}",
            manipulator_count);
      }
      manipulator_count++;
    }

    if (manipulator_count > 0) {
      ELOGFMT(INFO, "BlinkParseHTMLManipulator: Processed {} manipulators",
              manipulator_count);
    }

    return html;
  });

  context::current->script->ctx.on_bind.push_back([]() {
    ELOGFMT(DEBUG,
            "BlinkParseHTMLManipulator: Clearing manipulators on script bind");
    blink_parse_html_manipulators.clear();
  });
}
} // namespace chromatic
