mod cards;
mod pictures;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_shell::init())
    .plugin(tauri_plugin_opener::init())
    // After the two above: it saves and restores the folders the player has chosen, so a card folder
    // picked once can still be read after a restart.
    .plugin(tauri_plugin_persisted_scope::init())
    .plugin(tauri_plugin_process::init())
    .plugin(pictures::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .manage(sync::CardSync::default())
    // One list for the whole app: Tauri keeps only the last handler it is given.
    .invoke_handler(tauri::generate_handler![cards::read_card_list, sync::sync_check, sync::sync_run])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
