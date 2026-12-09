// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
compile_error!("Desktop clients currently support macOS, Windows and Linux X11 only");

fn main() {
  micromatrix_pi_mcp_lib::run();
}
