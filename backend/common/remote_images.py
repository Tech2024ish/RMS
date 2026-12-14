"""Photos added by link: the server downloads the image once and stores it like an upload.

The link comes from a user, so the download is guarded against server-side request
forgery: only http(s) on the standard ports, only public internet addresses (checked
after DNS resolution, and the connection goes to the checked address so a second DNS
answer cannot point it somewhere else), a few redirects at most (each one checked the
same way), a short timeout and the same 5 MB limit as uploads. What comes back is then
checked and re-encoded by ``prepare_photo`` like any uploaded file.
"""

import http.client
import ipaddress
import socket
import ssl
from urllib.parse import urljoin, urlsplit

from django.core.files.base import ContentFile
from rest_framework.exceptions import ValidationError

from .images import MAX_UPLOAD_BYTES

TIMEOUT_SECONDS = 10
MAX_REDIRECTS = 3
DEFAULT_PORTS = {"http": 80, "https": 443}
USER_AGENT = "RMS-photo-fetcher/1.0"


def _invalid(message):
    return ValidationError({"url": message})


def _public_address(host: str, port: int) -> str:
    """An address ``host`` resolves to, if every address it resolves to is public."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as exc:
        raise _invalid("We could not find that website. Check the link.") from exc
    addresses = {info[4][0] for info in infos}
    if not addresses or not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses):
        raise _invalid("This link points to a private address. Use a public photo link.")
    return sorted(addresses)[0]


def _parse(url: str):
    parts = urlsplit(url.strip())
    if parts.scheme not in DEFAULT_PORTS or not parts.hostname:
        raise _invalid("Enter a link that starts with http:// or https://.")
    if parts.username or parts.password:
        raise _invalid("Links with a username or password are not supported.")
    try:
        port = parts.port or DEFAULT_PORTS[parts.scheme]
    except ValueError as exc:
        raise _invalid("This link is not valid.") from exc
    if port != DEFAULT_PORTS[parts.scheme]:
        raise _invalid("Use a normal web link (no custom port).")
    return parts, port


class _PinnedHTTPConnection(http.client.HTTPConnection):
    """Connects to an already-checked address while sending the original host name."""

    def __init__(self, host, address, port, timeout):
        super().__init__(host, port, timeout=timeout)
        self._address = address

    def connect(self):
        self.sock = socket.create_connection((self._address, self.port), self.timeout)


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, address, port, timeout):
        self._tls = ssl.create_default_context()
        super().__init__(host, port, timeout=timeout, context=self._tls)
        self._address = address

    def connect(self):
        sock = socket.create_connection((self._address, self.port), self.timeout)
        self.sock = self._tls.wrap_socket(sock, server_hostname=self.host)


def _get(url: str):
    """(status, location, body) for one GET of ``url``; the body is read up to the limit."""
    parts, port = _parse(url)
    address = _public_address(parts.hostname, port)
    connection_class = _PinnedHTTPSConnection if parts.scheme == "https" else _PinnedHTTPConnection
    connection = connection_class(parts.hostname, address, port, TIMEOUT_SECONDS)
    path = parts.path or "/"
    if parts.query:
        path += "?" + parts.query
    try:
        connection.request("GET", path, headers={"User-Agent": USER_AGENT, "Accept": "image/*"})
        response = connection.getresponse()
        if 300 <= response.status < 400:
            return response.status, response.getheader("Location"), b""
        if response.status != 200:
            return response.status, None, b""
        body = response.read(MAX_UPLOAD_BYTES + 1)
        return response.status, None, body
    except (OSError, http.client.HTTPException) as exc:
        raise _invalid("We could not download a photo from that link.") from exc
    finally:
        connection.close()


def download_photo(url: str) -> ContentFile:
    """The image at ``url`` as a file ``prepare_photo`` can check; ValidationError on ``url``."""
    if not url or not url.strip():
        raise _invalid("Paste a link to a photo.")
    current = url.strip()
    for _ in range(MAX_REDIRECTS + 1):
        status, location, body = _get(current)
        if location:
            current = urljoin(current, location)
            continue
        if status != 200 or not body:
            raise _invalid("We could not download a photo from that link.")
        if len(body) > MAX_UPLOAD_BYTES:
            raise _invalid("That photo is larger than 5 MB. Use a smaller one.")
        return ContentFile(body, name="linked-photo")
    raise _invalid("That link redirects too many times.")


def photo_from_request(request):
    """The uploaded ``image`` file, or the photo downloaded from ``url`` in the request."""
    upload = request.FILES.get("image")
    if upload is not None:
        return upload
    url = request.data.get("url")
    if url:
        return download_photo(str(url))
    raise ValidationError({"image": "Choose a photo to upload or paste a link to one."})
