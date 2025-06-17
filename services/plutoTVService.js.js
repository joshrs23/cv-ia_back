const axios = require('axios');
const cheerio = require('cheerio'); // Para scraping HTML

async function getTodayAnimes() {

    try {

        const { data } = await axios.get('https://pluto.tv/es/on-demand/anime');
        const $ = cheerio.load(data);
        const animes = [];

        // Ejemplo: Extraer títulos y enlaces (ajusta según la estructura de PlutoTV)
        $('.anime-card').each((index, element) => {
          animes.push({
            title: $(element).find('h3').text(),
            url: $(element).find('a').attr('href'),
          });
        });

        return animes;

    } catch (error) {

        throw new Error('Error al scrapear PlutoTV');
        
    }

}

async function getLatinChannels() {
  return [
    {
      name: "South Park",
      url: "https://pluto.tv/es/on-demand/series/south-park",
      language: "español latino",
      thumbnail: "https://images.pluto.tv/channels/123/south-park.png"
    },
    // Agrega más canales...
  ];
}

module.exports = {
    getTodayAnimes,getLatinChannels,
};