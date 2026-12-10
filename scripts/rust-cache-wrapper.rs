// Cargo's compiler wrapper: cache registry crates only. The application crate
// embeds resources and is deliberately compiled directly on every release.
use std::{env, path::PathBuf, process::{Command, ExitCode}};

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1);
    let Some(rustc) = args.next() else { return ExitCode::FAILURE; };
    let registry = env::var_os("CARGO_HOME")
        .and_then(|p| PathBuf::from(p).join("registry").join("src").canonicalize().ok());
    let manifest = env::var_os("CARGO_MANIFEST_DIR")
        .and_then(|p| PathBuf::from(p).canonicalize().ok());
    let is_registry = registry.zip(manifest).is_some_and(|(root, dir)| {
        let Ok(relative) = dir.strip_prefix(root) else { return false; };
        let Some(index) = relative.components().next() else { return false; };
        let name = index.as_os_str().to_string_lossy();
        // Do not cache alternate registries or workspace/path dependencies.
        (name.starts_with("index.crates.io-") || name.starts_with("github.com-1ecc6299db9ec823"))
            && relative.components().count() == 2
    });
    let cache = env::var_os("FABER_SCCACHE");
    let mut command = match cache.filter(|_| is_registry && env::var_os("CARGO_PRIMARY_PACKAGE").is_none()) {
        Some(cache) => {
            let mut cmd = Command::new(cache);
            cmd.arg(&rustc);
            cmd
        },
        None => Command::new(&rustc),
    };
    match command.args(args).status() {
        Ok(status) => ExitCode::from(status.code().and_then(|c| u8::try_from(c).ok()).unwrap_or(1)),
        Err(error) => {
            eprintln!("Rust compiler wrapper: {error}");
            ExitCode::FAILURE
        }
    }
}
