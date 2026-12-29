use serde::{Deserialize,Serialize};

#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Batch {
    protocol: u8,
    id: u32,
    model_version: String,
    boxes: Vec<[f64;4]>,
}

#[tauri::command]
pub async fn layout_batch(mut batch: Batch) -> Result<Batch, &'static str> {
    if batch.protocol != 1 || batch.model_version.len()>128 || batch.boxes.len()>4096
        || batch.boxes.iter().any(|b| b[2]<0. || b[3]<0. || b.iter().any(|v| !v.is_finite() || v.abs()>1e9)) {
        return Err("invalid geometry");
    }
    tauri::async_runtime::spawn_blocking(move || {
        nkdb_geometry::relax(&mut batch.boxes);
        batch
    }).await.map_err(|_| "layout cancelled")
}
