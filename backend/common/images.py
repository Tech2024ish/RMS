"""Uploaded photos (restaurant covers, dish photos): checked, resized and re-encoded as JPEG.

Re-encoding strips metadata (such as GPS location in EXIF) and guarantees that what is
stored and served is a plain JPEG, whatever was uploaded.
"""

from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 40_000_000  # refuse decoding anything larger (e.g. a crafted "pixel bomb")
ACCEPTED_FORMATS = {"JPEG", "PNG", "WEBP"}
CONTENT_TYPE = "image/jpeg"


def prepare_photo(upload, *, max_side: int) -> tuple[bytes, int, int]:
    """JPEG bytes, width and height of ``upload`` fitted within ``max_side`` pixels.

    Raises a ValidationError on the ``image`` field for anything that is not a usable photo.
    """
    if upload is None:
        raise ValidationError({"image": "Choose a photo to upload."})
    if upload.size > MAX_UPLOAD_BYTES:
        raise ValidationError({"image": "Choose a photo smaller than 5 MB."})
    try:
        with Image.open(upload) as image:
            if image.format not in ACCEPTED_FORMATS:
                raise ValidationError({"image": "Upload a JPEG, PNG or WebP photo."})
            if image.width * image.height > MAX_PIXELS:
                raise ValidationError(
                    {"image": "This photo is too large. Use one under 40 megapixels."}
                )
            image = ImageOps.exif_transpose(image)
            image.thumbnail((max_side, max_side))
            if image.mode in ("RGBA", "LA", "P"):
                image = image.convert("RGBA")
                background = Image.new("RGB", image.size, (255, 255, 255))
                background.paste(image, mask=image.getchannel("A"))
                image = background
            elif image.mode != "RGB":
                image = image.convert("RGB")
            out = BytesIO()
            image.save(out, "JPEG", quality=85, optimize=True, progressive=True)
            return out.getvalue(), image.width, image.height
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        raise ValidationError({"image": "This file is not a photo we can read."}) from exc
