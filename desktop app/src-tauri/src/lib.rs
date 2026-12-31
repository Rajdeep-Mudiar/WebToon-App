mod local_backend;

use local_backend::BackendState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(BackendState::load())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            local_backend::local_register,
            local_backend::local_login,
            local_backend::local_me,
            local_backend::local_update_profile,
            local_backend::local_list_providers,
            local_backend::local_list_provider_models,
            local_backend::local_list_keys,
            local_backend::local_create_key,
            local_backend::local_update_key,
            local_backend::local_delete_key,
            local_backend::local_reorder_keys,
            local_backend::local_get_preferences,
            local_backend::local_update_preferences,
            local_backend::local_test_unsaved_key,
            local_backend::local_test_saved_key,
            local_backend::local_translate_page,
            local_backend::local_get_dashboard,
            local_backend::online_fetch_json,
            local_backend::online_fetch_image,
            local_backend::local_probe_local_models,
            local_backend::local_check_server_health,
            local_backend::local_enhance_prompt,
            local_backend::local_sd_request,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KawaiiToon Desktop");
}
