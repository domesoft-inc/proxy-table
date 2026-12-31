fn main() {
  // Commands of the shell's own, each of which the capabilities file must allow by name.
  let own = tauri_build::Attributes::new().plugin("pictures", tauri_build::InlinedPlugin::new().commands(&["prepare"]));
  tauri_build::try_build(own).expect("failed to run tauri-build");
}
