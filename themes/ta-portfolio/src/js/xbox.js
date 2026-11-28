import "core-js/stable";
import "regenerator-runtime/runtime";

const hideIndicator = () => {
  const el = document.querySelector(".last-played-game");
  if (el) el.style.display = "none";
};

fetch("https://xbox-proxy.thvanarkel.workers.dev")
  .then((res) => {
    if (!res.ok) throw new Error(`Xbox proxy returned HTTP ${res.status}`);
    return res.json();
  })
  .then((game) => {
    if (!game || !game.name) throw new Error("Xbox proxy returned no game");
    document.querySelector(".game-name").textContent = game.name;
    document.querySelector(".game-link").href =
      "https://www.xbox.com/games/store/" + game.titleId;
    if (game.displayImage) {
      document.querySelector(".game-image").src = game.displayImage;
    }
  })
  .catch((err) => {
    console.warn(err.message);
    hideIndicator();
  });
