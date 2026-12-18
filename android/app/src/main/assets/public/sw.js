/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "16729544d67c788d538e09d0648310a4"
  }, {
    "url": "pwa-512x512.png",
    "revision": "06b74baa2530acf29104ae3dff457125"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e24fac3f3addb34ad86de909a6fdde6b"
  }, {
    "url": "index.html",
    "revision": "dd7ccb2c054f24b45c55f55abf325347"
  }, {
    "url": "favicon.ico",
    "revision": "c851b46065b409b183073f6249b77f1d"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "c997775eaffdd20eb20dbaedac978568"
  }, {
    "url": "assets/index-Dl8SP8xz.css",
    "revision": null
  }, {
    "url": "assets/index-CEjC8xWl.js",
    "revision": null
  }, {
    "url": "assets/aistudio/v95hJh1T_400x400_965b72b6.jpg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "c997775eaffdd20eb20dbaedac978568"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e24fac3f3addb34ad86de909a6fdde6b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "06b74baa2530acf29104ae3dff457125"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "16729544d67c788d538e09d0648310a4"
  }, {
    "url": "assets/aistudio/v95hJh1T_400x400_965b72b6.jpg",
    "revision": "4a7012c8e936d80581ee6d1ff8e3ac53"
  }, {
    "url": "manifest.webmanifest",
    "revision": "e97835d5927f2841a8ef52f7dd5b84fb"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
