// Fills the "last played" pills on the home page from ListenBrainz.
//
// Last.fm's read API needs a paid Pro subscription since 1 December 2026, so
// plays now come from ListenBrainz (https://listenbrainz.org), whose read API
// is public, needs no key, and allows cross-origin requests.
//
//   .last-played      latest track that is not from SoundCloud (or "now playing")
//   .last-played-set  latest SoundCloud listen, e.g. a DJ set
//
// Both pills start hidden and only appear once there is something to show.

import "core-js/stable";
import "regenerator-runtime/runtime";

const API = "https://api.listenbrainz.org/1/user/";
const DEFAULT_USER = "thvanarkel";
// How far back to look for a SoundCloud listen.
const LISTEN_COUNT = 100;

const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ListenBrainz returned HTTP ${res.status} for ${url}`);
  return res.json();
};

const info = (listen) => listen.track_metadata.additional_info || {};

const isSoundCloud = (listen) => {
  const extra = info(listen);
  return (
    extra.music_service === "soundcloud.com" ||
    /soundcloud/i.test(extra.music_service_name || "") ||
    /^https?:\/\/(www\.|m\.)?soundcloud\.com\//.test(extra.origin_url || "")
  );
};

const coverArt = (listen) => {
  const m = listen.track_metadata.mbid_mapping;
  if (m && m.caa_id && m.caa_release_mbid) {
    return `https://coverartarchive.org/release/${m.caa_release_mbid}/${m.caa_id}-250.jpg`;
  }
  return null;
};

const trackUrl = (listen) => {
  const { artist_name, track_name } = listen.track_metadata;
  const origin = info(listen).origin_url;
  if (origin && /^https:\/\//.test(origin)) return origin;
  return `https://www.last.fm/music/${encodeURIComponent(artist_name)}/_/${encodeURIComponent(track_name)}`;
};

// SoundCloud's oEmbed endpoint is public and gives the set's artwork and
// uploader for a soundcloud.com URL.
const soundCloudDetails = async (url) => {
  try {
    return await getJson(
      "https://soundcloud.com/oembed?format=json&url=" + encodeURIComponent(url)
    );
  } catch (err) {
    console.warn(err.message);
    return null;
  }
};

const fillPill = (pill, { title, subtitle, url, image, nowPlaying }) => {
  const indicator = pill.querySelector(".track-indicator");
  if (nowPlaying) {
    indicator.classList.add("wiggle");
  } else {
    indicator.textContent = "last played:";
  }
  pill.querySelector(".track").textContent = title;
  pill.querySelector(".track-link").href = url;
  pill.querySelector(".artist").textContent = subtitle || "";
  const img = pill.querySelector(".track-image");
  if (image) img.src = image;
  pill.hidden = false;
};

const showMusic = (pill, listen, nowPlaying) => {
  const { track_name, artist_name } = listen.track_metadata;
  fillPill(pill, {
    title: track_name,
    subtitle: artist_name,
    url: trackUrl(listen),
    image: coverArt(listen),
    nowPlaying,
  });
};

const showSet = async (pill, listen, nowPlaying) => {
  const { track_name, artist_name } = listen.track_metadata;
  const url = info(listen).origin_url;
  const details = url ? await soundCloudDetails(url) : null;
  fillPill(pill, {
    title: track_name,
    subtitle: artist_name || (details && details.author_name),
    url: url || "https://soundcloud.com/search?q=" + encodeURIComponent(`${artist_name} ${track_name}`),
    image: details && details.thumbnail_url,
    nowPlaying,
  });
};

const run = async () => {
  const musicPill = document.querySelector(".last-played");
  const setPill = document.querySelector(".last-played-set");
  if (!musicPill && !setPill) return;

  const host = musicPill || setPill;
  const user = encodeURIComponent(host.dataset.user || DEFAULT_USER);

  const [playing, recent] = await Promise.all([
    getJson(`${API}${user}/playing-now`).catch(() => null),
    getJson(`${API}${user}/listens?count=${LISTEN_COUNT}`),
  ]);

  const current = playing && playing.payload.listens[0];
  const listens = recent.payload.listens;

  const pick = (wantSoundCloud) => {
    if (current && isSoundCloud(current) === wantSoundCloud) {
      return { listen: current, nowPlaying: true };
    }
    const listen = listens.find((l) => isSoundCloud(l) === wantSoundCloud);
    return listen ? { listen, nowPlaying: false } : null;
  };

  if (musicPill) {
    const music = pick(false);
    if (music) showMusic(musicPill, music.listen, music.nowPlaying);
  }
  if (setPill) {
    const set = pick(true);
    if (set) await showSet(setPill, set.listen, set.nowPlaying);
  }
};

// Both shortcodes load this script; only run it once.
if (!window.__lastPlayedLoaded) {
  window.__lastPlayedLoaded = true;
  const start = () => run().catch((err) => console.warn(err.message));
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}
