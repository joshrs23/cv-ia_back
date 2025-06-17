const plutoTVService = require('./plutoTVService.js');
const animeComService = require('./animeComService');

function getSourceService(sourceName) {
  const sources = {
    plutotv: plutoTVService,
    animecom: animeComService,
    // Puedes añadir más aquí: crunchyroll, plutoTV, etc.
  };

  return sources[sourceName] || anilistService;
}

module.exports = getSourceService;
