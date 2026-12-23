#![forbid(unsafe_code)]

//! Shared, validated protocol primitives for AegisBrowser.

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const MAX_ID_LEN: usize = 256;
pub const MAX_URL_LEN: usize = 16 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ValidationError {
    #[error("value must not be empty")]
    Empty,
    #[error("value exceeds the maximum length of {maximum} bytes")]
    TooLong { maximum: usize },
    #[error("value contains a control character")]
    ControlCharacter,
    #[error("URL must use http or https")]
    UnsupportedUrlScheme,
    #[error("URL is invalid")]
    InvalidUrl,
}

fn validate_text(value: &str, maximum: usize) -> Result<(), ValidationError> {
    if value.is_empty() {
        return Err(ValidationError::Empty);
    }
    if value.len() > maximum {
        return Err(ValidationError::TooLong { maximum });
    }
    if value.chars().any(char::is_control) {
        return Err(ValidationError::ControlCharacter);
    }
    Ok(())
}

macro_rules! bounded_id {
    ($name:ident) => {
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            pub fn new(value: impl Into<String>) -> Result<Self, ValidationError> {
                let value = value.into();
                validate_text(&value, MAX_ID_LEN)?;
                Ok(Self(value))
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = ValidationError;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }

        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }
    };
}

bounded_id!(RequestId);
bounded_id!(TabId);
bounded_id!(FrameId);
bounded_id!(ProcessId);
bounded_id!(ExtensionId);

/// A navigation URL accepted by browser IPC. Network policy still must validate DNS,
/// redirects, credentials, and destination addresses at the network boundary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct WebUrl(String);

impl WebUrl {
    pub fn parse(value: impl Into<String>) -> Result<Self, ValidationError> {
        let value = value.into();
        validate_text(&value, MAX_URL_LEN)?;
        let (scheme, rest) = value.split_once("://").ok_or(ValidationError::InvalidUrl)?;
        if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
            return Err(ValidationError::UnsupportedUrlScheme);
        }
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        if authority.is_empty() || authority.contains('@') {
            return Err(ValidationError::InvalidUrl);
        }
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for WebUrl {
    type Error = ValidationError;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::parse(value)
    }
}

impl From<WebUrl> for String {
    fn from(value: WebUrl) -> Self {
        value.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_reject_empty_oversized_and_controls() {
        assert_eq!(TabId::new(""), Err(ValidationError::Empty));
        assert_eq!(
            TabId::new("bad\nvalue"),
            Err(ValidationError::ControlCharacter)
        );
        assert!(matches!(
            TabId::new("x".repeat(MAX_ID_LEN + 1)),
            Err(ValidationError::TooLong { .. })
        ));
    }

    #[test]
    fn urls_allow_web_schemes_and_reject_privileged_schemes_and_credentials() {
        assert!(WebUrl::parse("https://example.test/a").is_ok());
        assert!(WebUrl::parse("http://example.test").is_ok());
        assert_eq!(
            WebUrl::parse("file:///etc/passwd"),
            Err(ValidationError::UnsupportedUrlScheme)
        );
        assert_eq!(
            WebUrl::parse("https://user@example.test"),
            Err(ValidationError::InvalidUrl)
        );
    }
}
