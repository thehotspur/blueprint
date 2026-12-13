# Changelog

## 0.2.0

- `mount(application)` mounts the explorer at `/docs`, titled with the app's name, and `mount_at` takes another path. The route-list function is now `routes`; `mount_tools` is gone.
- Every request is recorded, and the failed ones have their own page at `/docs/errors`, called Failed requests. In development the explorer, the requests and the failures join the development dashboard.
- `hotspur install blueprint` mounts it.

## 0.1.0

- Initial release of `blueprint`, a Hotspur spur.
- Licensed under the Apache License, Version 2.0.
