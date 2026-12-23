#![forbid(unsafe_code)]

//! Typed IPC contract. This crate defines message shapes; channel authentication,
//! peer identity binding, authorization, and bounded transport are responsibilities
//! of the process manager and receiving service.

use aegis_common::{ExtensionId, FrameId, ProcessId, RequestId, TabId, WebUrl};
use bincode::Options;
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const PROTOCOL_VERSION: u16 = 1;
pub const MAX_MESSAGE_BYTES: u64 = 1_048_576;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Envelope<T> {
    pub protocol_version: u16,
    pub request_id: RequestId,
    pub body: T,
}

impl<T> Envelope<T> {
    pub fn new(request_id: RequestId, body: T) -> Self {
        Self {
            protocol_version: PROTOCOL_VERSION,
            request_id,
            body,
        }
    }

    pub fn validate_version(&self) -> Result<(), ProtocolError> {
        if self.protocol_version == PROTOCOL_VERSION {
            Ok(())
        } else {
            Err(ProtocolError::UnsupportedVersion(self.protocol_version))
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BrowserRequest {
    Navigate {
        tab_id: TabId,
        url: WebUrl,
    },
    CloseTab {
        tab_id: TabId,
    },
    RendererReady {
        process_id: ProcessId,
        tab_id: TabId,
        frame_id: FrameId,
    },
    ExtensionRequest {
        extension_id: ExtensionId,
        tab_id: Option<TabId>,
        operation: ExtensionOperation,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExtensionOperation {
    ReadStorage { key: String },
    WriteStorage { key: String, value: Vec<u8> },
    SendTabMessage { tab_id: TabId, payload: Vec<u8> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BrowserReply {
    Accepted,
    Rejected { code: RejectionCode },
    StorageValue { value: Option<Vec<u8>> },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RejectionCode {
    Unauthorized,
    InvalidState,
    ResourceLimit,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ProtocolError {
    #[error("unsupported IPC protocol version: {0}")]
    UnsupportedVersion(u16),
    #[error("IPC serialization failed: {0}")]
    Serialization(String),
    #[error("IPC payload exceeds {MAX_MESSAGE_BYTES} bytes")]
    TooLarge,
}

// Protocol v1 uses bincode's fixed-width integers in both directions.
fn wire_options() -> impl Options {
    bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(MAX_MESSAGE_BYTES)
}

/// Bincode 1.3 checks the limit during sizing, before allocating the output Vec.
pub fn encode<T: Serialize>(message: &T) -> Result<Vec<u8>, ProtocolError> {
    let bytes = wire_options()
        .serialize(message)
        .map_err(|error| match *error {
            bincode::ErrorKind::SizeLimit => ProtocolError::TooLarge,
            other => ProtocolError::Serialization(other.to_string()),
        })?;
    // A custom Serialize implementation can differ between sizing and writing.
    if bytes.len() as u64 > MAX_MESSAGE_BYTES {
        return Err(ProtocolError::TooLarge);
    }
    Ok(bytes)
}

/// Decode with bincode's byte limit to avoid unbounded input allocation.
pub fn decode<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> Result<T, ProtocolError> {
    if bytes.len() as u64 > MAX_MESSAGE_BYTES {
        return Err(ProtocolError::TooLarge);
    }
    wire_options()
        .deserialize(bytes)
        .map_err(|error| ProtocolError::Serialization(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_typed_navigation_message() {
        let message = Envelope::new(
            RequestId::new("request-1").unwrap_or_else(|error| panic!("valid test ID: {error}")),
            BrowserRequest::Navigate {
                tab_id: TabId::new("tab-1")
                    .unwrap_or_else(|error| panic!("valid test ID: {error}")),
                url: WebUrl::parse("https://example.test/")
                    .unwrap_or_else(|error| panic!("valid test URL: {error}")),
            },
        );
        let encoded = encode(&message).unwrap_or_else(|error| panic!("encode: {error}"));
        let decoded: Envelope<BrowserRequest> =
            decode(&encoded).unwrap_or_else(|error| panic!("decode: {error}"));
        assert_eq!(decoded, message);
        assert_eq!(decoded.validate_version(), Ok(()));
    }

    #[test]
    fn preserves_v1_wire_format() -> Result<(), Box<dyn std::error::Error>> {
        let reply = Envelope::new(
            RequestId::new("r")?,
            BrowserReply::StorageValue {
                value: Some(vec![0, 127, 255]),
            },
        );
        let legacy = bincode::serialize(&reply)?;
        assert_eq!(encode(&reply)?, legacy);
        assert_eq!(decode::<Envelope<BrowserReply>>(&legacy)?, reply);
        Ok(())
    }

    #[test]
    fn exact_limit_includes_length_prefix() -> Result<(), ProtocolError> {
        let mut text = "a".repeat(MAX_MESSAGE_BYTES as usize - size_of::<u64>());
        let mut bytes = encode(&text)?;
        assert_eq!(bytes.len() as u64, MAX_MESSAGE_BYTES);
        assert_eq!(decode::<String>(&bytes)?, text);
        text.push('b');
        bytes.push(b'b');
        assert_eq!(encode(&text), Err(ProtocolError::TooLarge));
        assert_eq!(decode::<String>(&bytes), Err(ProtocolError::TooLarge));
        Ok(())
    }

    #[test]
    fn oversized_payload_stops_during_sizing_pass() {
        use std::cell::Cell;

        struct CountPasses {
            text: String,
            passes: Cell<u32>,
        }

        impl Serialize for CountPasses {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                self.passes.set(self.passes.get() + 1);
                serializer.serialize_str(&self.text)
            }
        }

        let message = CountPasses {
            text: "a".repeat(MAX_MESSAGE_BYTES as usize),
            passes: Cell::new(0),
        };
        assert_eq!(encode(&message), Err(ProtocolError::TooLarge));
        assert_eq!(message.passes.get(), 1);
    }

    #[test]
    fn rejects_trailing_bytes() -> Result<(), ProtocolError> {
        let mut bytes = encode(&BrowserReply::Accepted)?;
        bytes.push(0);
        assert!(matches!(
            decode::<BrowserReply>(&bytes),
            Err(ProtocolError::Serialization(_))
        ));
        Ok(())
    }

    #[test]
    fn rejects_wrong_protocol_version() {
        let envelope = Envelope {
            protocol_version: 99,
            request_id: RequestId::new("r")
                .unwrap_or_else(|error| panic!("valid test ID: {error}")),
            body: BrowserReply::Accepted,
        };
        assert_eq!(
            envelope.validate_version(),
            Err(ProtocolError::UnsupportedVersion(99))
        );
    }
}
