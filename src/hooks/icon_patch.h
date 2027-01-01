#pragma once

namespace chromatic::hooks {

// Replace the host process's window and notification-area (tray) icons with
// the Chromatic Cloud icon. Safe to call from any injected process; it is a
// no-op when the brand executable/icon cannot be found.
void install_icon_patch();

} // namespace chromatic::hooks
