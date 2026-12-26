fn main() {
  println!("cargo:rustc-check-cfg=cfg(nk_standard)");
  println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
  let config=std::env::var("TAURI_CONFIG").unwrap_or_default();
  if !config.contains("app.nkdb.exam") && !config.contains("dist-exam") {
    println!("cargo:rustc-cfg=nk_standard");
  }
  tauri_build::build()
}
