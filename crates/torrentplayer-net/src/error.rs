// SPDX-License-Identifier: MIT OR Apache-2.0

//! Errors from the network layer. Messages are written for users and never contain secrets.

/// Why a connection or setting failed.
#[derive(Debug, thiserror::Error)]
pub enum NetError {
    /// A setting is malformed.
    #[error("{0}")]
    InvalidConfig(String),
    /// The kill switch is blocking traffic because the selected tunnel or proxy is not
    /// connected.
    #[error("流量被网络熔断阻止：{0}")]
    KillSwitch(String),
    /// IPv6 destinations are refused while traffic is tunneled or proxied.
    #[error("在流量经过 VPN 或代理时 IPv6 已关闭")]
    Ipv6Disabled,
    /// A destination from an untrusted source is on the user's own network (see
    /// [`is_public_ip`](crate::is_public_ip)).
    #[error("拒绝对本地网络地址的连接")]
    NotPublic,
    /// The selected mode cannot work on this platform.
    #[error("{0}")]
    Unsupported(String),
    /// The WireGuard tunnel is not working (for example, the server does not respond).
    #[error("network interface unavailable: {0}")]
    InterfaceUnavailable(String),
    /// The SOCKS5 proxy could not be reached.
    #[error("无法连接代理：{0}")]
    ProxyUnreachable(std::io::Error),
    /// The SOCKS5 proxy refused, or broke the protocol.
    #[error("proxy: {0}")]
    Proxy(#[from] crate::socks5::Socks5Error),
    /// A network operation timed out.
    #[error("timed out")]
    Timeout,
    /// An I/O error.
    #[error("{0}")]
    Io(#[from] std::io::Error),
    /// The connection check failed.
    #[error("{0}")]
    Http(String),
}
