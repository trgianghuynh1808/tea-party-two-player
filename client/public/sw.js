// Only here because some browsers ask for a service worker before they offer to install the game.
// It must never answer a request itself or keep a cache: every load comes from the network, so a deploy shows at once
// and version.json, the game server and /portal work as if this file didn't exist.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("fetch", () => {});
