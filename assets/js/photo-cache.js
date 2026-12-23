// <img photo-src="{{person.photo}}">: ng-src for profile photos, served from a
// copy this browser keeps for up to 30 days, so the CDN is asked for each
// photo once. Load it after angular.min.js; it works in every page's app.
//
// The store is the one the React console uses. src/lib/photoCache.js explains
// how it works: keep the cache name, the stamp and the limits the same.
(function () {
  'use strict';

  var CACHE_NAME = 'crisprPilotPhotos.v1';
  var SAVED_AT = 'x-photo-saved-at';
  var MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  var MAX_PHOTOS = 2000;
  var MAX_BYTES = 5 * 1024 * 1024;
  var CDN_ADDRESS = /^https:\/\/[a-z0-9-]+\.b-cdn\.net\//i;

  var local = {}; // address -> Promise of the address to show, for this page load

  function savedAtOf(response) {
    return Number(response.headers.get(SAVED_AT)) || 0;
  }

  function isFresh(savedAt) {
    var age = Date.now() - savedAt;
    return age >= 0 && age < MAX_AGE_MS;
  }

  function openStore() {
    return window.caches ? window.caches.open(CACHE_NAME) : Promise.reject(new Error('no Cache Storage'));
  }

  function readStored(url) {
    return openStore().then(function (store) {
      return store.match(url).then(function (response) {
        if (!response) return null;
        if (isFresh(savedAtOf(response))) return response.blob();
        return store.delete(url).then(function () { return null; });
      });
    }).catch(function () { return null; });
  }

  function keep(url, blob) {
    return openStore().then(function (store) {
      var headers = { 'content-type': blob.type };
      headers[SAVED_AT] = String(Date.now());
      return store.put(url, new Response(blob, { headers: headers }));
    }).catch(function () { /* full or blocked: shown for this page load only */ });
  }

  function download(url) {
    return fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (response) {
      return response.ok ? response.blob() : null;
    }).then(function (blob) {
      if (!blob || !blob.size || blob.size > MAX_BYTES || !/^image\//.test(blob.type)) return null;
      return keep(url, blob).then(function () { return blob; });
    });
  }

  // The address to show for `url`: a local copy, or `url` itself when it is
  // not on the CDN or could not be downloaded.
  function localAddress(url) {
    if (!local[url]) {
      local[url] = readStored(url).then(function (blob) {
        return blob || download(url);
      }).then(function (blob) {
        return blob ? URL.createObjectURL(blob) : url;
      }).catch(function () { return url; });
    }
    return local[url];
  }

  // Delete copies past 30 days, and the oldest beyond MAX_PHOTOS.
  function prune() {
    openStore().then(function (store) {
      return store.keys().then(function (requests) {
        return Promise.all(requests.map(function (request) {
          return store.match(request).then(function (response) {
            return { request: request, savedAt: response ? savedAtOf(response) : 0 };
          });
        }));
      }).then(function (photos) {
        photos.sort(function (a, b) { return b.savedAt - a.savedAt; });
        return Promise.all(photos.filter(function (photo, i) {
          return i >= MAX_PHOTOS || !isFresh(photo.savedAt);
        }).map(function (photo) { return store.delete(photo.request); }));
      });
    }).catch(function () { /* ignore */ });
  }
  window.setTimeout(prune, 10000);

  // Added to Angular's own module, so no page has to list a dependency.
  window.angular.module('ng').config(['$compileProvider', function ($compileProvider) {
    $compileProvider.directive('photoSrc', function () {
      return {
        restrict: 'A',
        link: function (scope, element, attrs) {
          var img = element[0];
          attrs.$observe('photoSrc', function (url) {
            if (!url) { img.removeAttribute('src'); return; }
            if (!CDN_ADDRESS.test(url)) { img.src = url; return; }
            // The row may show someone else by now: only the latest address counts.
            localAddress(url).then(function (address) {
              if (attrs.photoSrc === url) img.src = address;
            });
          });
        }
      };
    });
  }]);
}());
