# Bolt Shelf

The Odin Project's Inventory Application: the stock of a made-up cloth shop. Each shelf (category) holds bolts of cloth (items). A bolt is drawn unrolled along a tailor's tape, so its length on screen is the metres left on it.

## The tables, planned before any code

```
shelves                                  bolts
-------                                  -----
id           identity, primary key  <--  shelf_id      integer, not null, references shelves(id) ON DELETE RESTRICT
name         varchar(40), unique         id            identity, primary key
             (case ignored), not blank   name          varchar(60), not blank, unique on its shelf (case ignored)
about        varchar(200), may be ''     colour        one of 8 dyes (check constraint)
created      timestamptz                 pattern       plain | stripes | checks | dots | waves (check constraint)
                                         price_ksh     integer, 1 to 100000, price of one metre in shillings
                                         tenths        integer, 0 to 5000, metres left in tenths (12.5 m = 125)
                                         notes         varchar(300), may be ''
                                         updated       timestamptz
```

- One shelf holds many bolts; a bolt sits on exactly one shelf.
- Metres are kept as whole tenths, so 0.1 + 0.2 never turns into 0.30000000000000004.
- **Removing a shelf that still holds bolts**: the database refuses (`ON DELETE RESTRICT`), so a bug can never wipe stock. The page offers to move every bolt to another shelf and remove the empty one in a single transaction, or to remove the bolts first.
- **Admin password (extra credit)**: editing or removing anything asks for `ADMIN_PASSWORD` from `.env`. Adding is open, as the lesson only asks to guard destructive actions. The password is compared as a SHA-256 digest with `timingSafeEqual` and is never printed, logged or sent back in a page.

## Settings

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | The PostgreSQL address, `postgresql://user:password@host:5432/db` |
| `DATABASE_SSL` | `true` for a hosted database that needs TLS. Leave it out locally. |
| `DATABASE_SSL_VERIFY` | `false` only if the host signs its own certificate |
| `ADMIN_PASSWORD` | Asked for before any edit or removal. At least 12 characters. |
| `PORT` | Port to listen on (3000 by default). Hosts set it themselves. |
| `HOST` | `127.0.0.1` by default, so only this computer can reach it. A host needs `0.0.0.0`. |
| `TEST_DATABASE_URL` | A separate database the tests empty and refill |

To deploy: set the variables above on the host, build with `npm ci --ignore-scripts`, start with `npm start`, then run `npm run populate` once against the hosted database.

## Run it

```
cp .env.example .env              # fill in the passwords
npm ci --ignore-scripts
npm run populate                  # tables plus sample stock; safe to run twice
npm start                         # http://localhost:3000
npm test                          # uses TEST_DATABASE_URL, never the real stock
python faults.py                  # plants each fault in turn and checks a test fails
```
