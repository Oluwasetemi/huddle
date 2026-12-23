use std::{
    env, fs,
    io::Write as _,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};

const SESSION_FILE_NAME: &str = "session.json";

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
pub struct SavedSession {
    pub api_base: String,
    pub token: String,
}

pub fn load() -> Result<Option<SavedSession>, String> {
    load_from(&session_path()?)
}

pub fn save(api_base: &str, token: &str) -> Result<(), String> {
    save_to(
        &session_path()?,
        &SavedSession {
            api_base: api_base.to_string(),
            token: token.to_string(),
        },
    )
}

pub fn clear() -> Result<(), String> {
    clear_at(&session_path()?)
}

fn session_path() -> Result<PathBuf, String> {
    if let Some(path) = env::var_os("HUDDLE_SESSION_PATH") {
        return Ok(PathBuf::from(path));
    }

    #[cfg(target_os = "macos")]
    let directory = env::var_os("HOME")
        .map(PathBuf::from)
        .map(|home| home.join("Library/Application Support/Huddle"));

    #[cfg(target_os = "windows")]
    let directory = env::var_os("APPDATA")
        .map(PathBuf::from)
        .map(|app_data| app_data.join("Huddle"));

    #[cfg(all(unix, not(target_os = "macos")))]
    let directory = env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".config"))
        })
        .map(|config| config.join("huddle"));

    directory
        .map(|directory| directory.join(SESSION_FILE_NAME))
        .ok_or_else(|| "could not locate the current user's configuration folder".to_string())
}

fn load_from(path: &Path) -> Result<Option<SavedSession>, String> {
    let contents = match fs::read_to_string(path) {
        Ok(contents) => contents,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("could not read saved session: {error}")),
    };
    let session: SavedSession = serde_json::from_str(&contents)
        .map_err(|error| format!("saved session is invalid: {error}"))?;
    if session.api_base.trim().is_empty() || session.token.trim().is_empty() {
        return Err("saved session is missing its API address or token".to_string());
    }
    Ok(Some(session))
}

fn save_to(path: &Path, session: &SavedSession) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "saved session path has no parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("could not create session folder: {error}"))?;
    restrict_directory(parent)?;

    let contents = serde_json::to_vec(session)
        .map_err(|error| format!("could not encode saved session: {error}"))?;
    let mut file = open_private_file(path)?;
    file.write_all(&contents)
        .map_err(|error| format!("could not write saved session: {error}"))?;
    file.sync_all()
        .map_err(|error| format!("could not finish writing saved session: {error}"))
}

fn clear_at(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("could not remove saved session: {error}")),
    }
}

#[cfg(unix)]
fn restrict_directory(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt as _;

    fs::set_permissions(path, fs::Permissions::from_mode(0o700))
        .map_err(|error| format!("could not protect session folder: {error}"))
}

#[cfg(not(unix))]
fn restrict_directory(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
fn open_private_file(path: &Path) -> Result<fs::File, String> {
    use std::os::unix::fs::OpenOptionsExt as _;

    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|error| format!("could not open saved session: {error}"))
}

#[cfg(not(unix))]
fn open_private_file(path: &Path) -> Result<fs::File, String> {
    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)
        .map_err(|error| format!("could not open saved session: {error}"))
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::*;

    fn test_path(name: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time should be after the Unix epoch")
            .as_nanos();
        env::temp_dir().join(format!(
            "huddle-session-{name}-{}-{nonce}",
            std::process::id()
        ))
    }

    #[test]
    fn saves_loads_and_clears_a_session() {
        let directory = test_path("round-trip");
        let path = directory.join(SESSION_FILE_NAME);
        let session = SavedSession {
            api_base: "http://127.0.0.1:4444".to_string(),
            token: "signed-token".to_string(),
        };

        save_to(&path, &session).expect("session should save");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;

            let mode = fs::metadata(&path)
                .expect("session metadata should be readable")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }
        assert_eq!(
            load_from(&path).expect("session should load"),
            Some(session)
        );
        clear_at(&path).expect("session should clear");
        assert_eq!(load_from(&path).expect("missing session is valid"), None);

        fs::remove_dir_all(directory).expect("test directory should be removable");
    }

    #[test]
    fn rejects_incomplete_sessions() {
        let directory = test_path("incomplete");
        let path = directory.join(SESSION_FILE_NAME);
        fs::create_dir_all(&directory).expect("test directory should be created");
        fs::write(&path, r#"{"api_base":"","token":"token"}"#)
            .expect("test session should be written");

        assert_eq!(
            load_from(&path).expect_err("incomplete session should fail"),
            "saved session is missing its API address or token"
        );

        fs::remove_dir_all(directory).expect("test directory should be removable");
    }
}
