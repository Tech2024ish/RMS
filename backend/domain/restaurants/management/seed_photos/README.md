# Approved demo photos

Photos in this folder are shared through Git so that every contributor's local database shows
the same restaurant covers, dish photos and stock photos. The `seed_demo_data` command reads
them and stores them in PostgreSQL the same way an upload from the app does. The app itself
never reads this folder.

Only **approved demo photos** belong here: pictures the team has the right to use, chosen for
the seeded demo restaurants. Never put photos that users uploaded, exports of a database or
database backups in this folder (or anywhere else in Git).

## Where the photos go

Each file is named after what it shows, so the command can find it without database ids:

```
seed_photos/
  restaurants/<restaurant>.jpg           cover photo of a restaurant
  dishes/<restaurant>/<dish>.jpg         photo of a dish on that restaurant's menu
  inventory/<restaurant>/<stock item>.jpg  photo of a stock item of that restaurant
```

`<restaurant>`, `<dish>` and `<stock item>` are the names used in
`commands/seed_demo_data.py`, written as a lowercase "slug": accents dropped, spaces turned
into hyphens and other punctuation removed (Django's `slugify`). For example:

| Name in the seed command | File |
| --- | --- |
| Kigali Heights Grill (cover) | `restaurants/kigali-heights-grill.jpg` |
| Brochette y'Ihene at Kigali Heights Grill | `dishes/kigali-heights-grill/brochette-yihene.jpg` |
| Tilapia Grillée at Kigali Heights Grill | `dishes/kigali-heights-grill/tilapia-grillee.jpg` |
| Pilau ya Kuku at Nyamirambo Spice House | `dishes/nyamirambo-spice-house/pilau-ya-kuku.jpg` |
| Coffee beans (stock) at Lake Kivu Coffee Corner | `inventory/lake-kivu-coffee-corner/coffee-beans.jpg` |

`.jpg` is preferred; `.jpeg`, `.png` and `.webp` work too. Use lowercase file names.

## Getting the photos

They come with the repository: `git pull` brings in new or changed photos. Then load them into
your database:

```bash
docker compose exec web python backend/manage.py seed_demo_data --password <password>
```

(Rebuild first with `docker compose up --build -d` if your image is older than the photos: the
web container has no source mount, so it reads the photos baked into its image.)

The command is safe to run again and again. For every photo it reports one of:

- **imported**: stored for the restaurant, dish or stock item it is named after;
- **already in place**: the same photo is stored already, so nothing is written;
- **kept**: the item has a photo of its own (one uploaded in the app, or a linked cover
  image), which is never replaced. An approved photo imported by an earlier run counts too,
  because the database cannot tell it from an upload: when an approved photo changes in Git,
  pass `--replace-photos` to load the new version;
- **failed**: the file is not a usable photo (wrong format, over 5 MB, too large in pixels or
  unreadable). Other photos are still imported;
- **unmatched**: no seeded restaurant, dish or stock item has that name (usually a typo).

A dish without an approved photo gets a generated placeholder, and a placeholder drawn by an
earlier run is replaced as soon as an approved photo arrives. A dish linked to a stock item
with a photo shows that photo when it has none of its own.

`--replace-photos` also replaces photos of their own (uploads, linked cover images) on the
seeded restaurants, dishes and stock items, for example to see a changed approved photo over a
photo you uploaded while testing:

- a restaurant cover or stock photo is replaced only by its approved photo; without one it is
  left alone;
- a dish gets its approved photo. Without a usable one, it loses its own photo when a linked
  stock item has a photo (which then shows instead), and otherwise gets a new placeholder;
- a photo identical to the approved one is not rewritten, and nothing outside the seeded
  restaurants is touched.

`--no-photos` skips photos entirely.

## Adding an approved photo

1. Use the original exported photo (not a screenshot or a photo downloaded back from the app),
   one you are allowed to share. Keep it under 5 MB; around 1600 px on the longest side is
   plenty, because uploads are resized to 1600 px (covers) or 1200 px (dishes, stock).
2. Name it as above and put it in the right folder.
3. Run `seed_demo_data` and check that the report lists it as **imported** (not unmatched or
   failed).
4. Commit the photo with a note on where it came from.

To rename a dish or restaurant in the seed command, rename its photo too.

## Demo photos and real uploads

Photos uploaded in the app (restaurant covers, dish photos, stock photos) are stored in that
environment's database and stay there: they are not exported to Git. Production only has the
photos its owners upload. `seed_demo_data` runs only with the development or test settings
modules, and refuses to run when the environment holds a complete production configuration
(even if `DJANGO_SETTINGS_MODULE` is unset, when `manage.py` would fall back to the development
settings). Pass `--allow-production` only for a controlled demo server; even then it never
replaces a photo an owner uploaded unless `--replace-photos` is also given.
