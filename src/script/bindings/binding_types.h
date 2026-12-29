#pragma once

#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "../../hooks/blink_parse_html_manipulator.h"

namespace qjs {
template <typename T> struct rest;
}

namespace chromatic::js {
struct chrome {
  struct blink {
    struct blink_parse_manipulate_context {
      std::string html;
      std::string url;
    };
    static void add_blink_parse_html_manipulator(
        std::function<std::string(std::string)>);

    static bool is_parse_html_manipulator_available() {
      return chromatic::blink_parse_html_manipulator::is_available();
    }
  };
};

struct infra {
  static void log(qjs::rest<std::string> msg);
};

// Filesystem helpers for loading BetterNCM-style plugins from disk.
// All paths are UTF-8; wide conversion is used internally for Win32 APIs.
struct fs {
  static std::string data_dir();
  static std::string exe_dir();
  static std::optional<std::string> read_text(const std::string &path);
  static bool write_text(const std::string &path, const std::string &content);
  static bool exists(const std::string &path);
  static bool is_dir(const std::string &path);
  static int64_t file_size(const std::string &path);
  static std::vector<std::string> list(const std::string &path);
  static bool create_dir(const std::string &path);
  static bool remove(const std::string &path);
  static bool extract_zip(const std::string &zip_path,
                          const std::string &dest_dir);
};
} // namespace chromatic::js