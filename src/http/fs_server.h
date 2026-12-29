#pragma once

namespace chromatic::http {

// Starts the BetterNCM-compatible local HTTP filesystem bridge in the main
// process. Bound to 127.0.0.1 on an ephemeral port; writes api.json into
// config::data_directory() so host-side scripts can inject the address into
// the CEF page. Calling more than once is a no-op.
void start_fs_server();

} // namespace chromatic::http
