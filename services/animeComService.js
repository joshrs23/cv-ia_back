const axios = require('axios');
const cheerio = require('cheerio');

async function getWeeklyAnimes() {

    try {

        const { data } = await axios.get('https://www.animeid.tv', {
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        //console.log(data.substring(0, 5000000000000000));
        const $ = cheerio.load(data);
        const weeklyAnimes = [];

        // Ejemplo: Extraer animes por día (ajusta selectores según la página real)
        $('section.lastcap .title').each((i, dayElement) => {
            const dayText = $(dayElement).text().trim();
            
            // Verificar si es un título de día (contiene una fecha)
            if (dayText.includes('de') && dayText.includes('del')) {
                const dayName = dayText.split(',')[0].trim(); // Extraer "Monday", "Sunday", etc.
                
                const dayContainer = $(dayElement).next('.dia');
                const animes = [];

                dayContainer.find('article').each((j, animeElement) => {
                    const anime = {
                        title: $(animeElement).find('header').text().trim(),
                        url: $(animeElement).find('a').attr('href'),
                        image: $(animeElement).find('img').attr('src'),
                        views: $(animeElement).find('.p').text().replace('Reproducciones: ', '').trim(),
                        day: dayName
                    };
                    animes.push(anime);
                });

                weeklyAnimes.push({
                    day: dayName,
                    fullDate: dayText,
                    animes: animes
                });
            }
        });

        return weeklyAnimes;

    } catch (error) {

        console.error("Error scraping weekly animes:", error.message);
        return [];

    }

}

async function getAnimeVideos(animeUrl) {

    try {

        /*const { data } = await axios.get("https://www.animeid.tv"+animeUrl);
        const $ = cheerio.load(data);
        const videos = [];

        // Extrae todos los videos disponibles (ej: episodios)
        $('.episode-list li').each((i, episodeElement) => {
            videos.push({
                episode: $(episodeElement).find('.episode-number').text().trim(),
                url: $(episodeElement).find('a').attr('href'),
                title: $(episodeElement).find('.episode-title').text().trim()
            });
        });

        return videos.length > 0 ? videos : [{ error: "No se encontraron episodios" }];*/

        const fullUrl = animeUrl.startsWith('http') ? animeUrl : `https://www.animeid.tv${animeUrl}`;console.log(fullUrl);
        
        const { data } = await axios.get(fullUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                'Referer': 'https://www.animeid.tv/'
            }
        });
        //console.log(data.substring(0, 5000000000000000));
        const $ = cheerio.load(data);
        const videos = [];

        // Extraer los enlaces de los mirrors (SHG, iOS, etc.)
        $('#mirrors li.tab').each((i, element) => {
            const tabId = $(element).attr('data-tab-id');
            const tabTitle = $(element).attr('data-old-title') || $(element).text().trim();

            // Ahora buscamos en la sección correspondiente de .subtab
            $(`#partes .subtab[data-tab-id="${tabId}"] .parte`).each((j, parte) => {
                const rawData = $(parte).attr('data');
                if (rawData) {
                    const decoded = decodeUnicode(rawData);

                    // Aquí buscamos todos los iframes que puedan existir
                    const matches = [...decoded.matchAll(/<iframe[^>]*src="([^"]+)"[^>]*>/gi)];
                    matches.forEach(match => {
                        const iframeUrl = match[1];
                        if (iframeUrl) {
                            videos.push({
                                server: tabTitle,
                                url: iframeUrl,
                                type: 'iframe'
                            });
                        }
                    });
                }
            });
        });

        // fallback si no encuentra nada
        if (videos.length === 0) {
            const scriptContent = $('script').text();
            const urlPatterns = [
                /file:\s*["']([^"']+)["']/i,
                /src\s*:\s*["']([^"']+)["']/i,
                /url\s*:\s*["']([^"']+)["']/i
            ];

            for (const pattern of urlPatterns) {
                const match = scriptContent.match(pattern);
                if (match && match[1]) {
                    videos.push({
                        type: 'script',
                        url: match[1],
                        source: 'Script fallback'
                    });
                    break;
                }
            }
        }

        return videos.length > 0 ? videos : [{ error: 'No se encontraron enlaces de video' }];

    } catch (error) {

        console.error("Error scraping anime videos:", error.message);
        return [];

    }
}

function decodeUnicode(str) {
    return str.replace(/\\u[\dA-F]{4}/gi, match =>
        String.fromCharCode(parseInt(match.replace(/\\u/g, ''), 16))
    );
}

async function searchAnime(query) {

    try {
        const searchUrl = `https://www.animeid.tv/ajax/search?q=${encodeURIComponent(query)}`;
        
        const { data } = await axios.get(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                'Referer': 'https://www.animeid.tv/',
                'X-Requested-With': 'XMLHttpRequest'
            }
        });

        // Filtrar resultados válidos (excluyendo el último item "Ver más resultados")
        const validResults = data.filter(item => item.id !== "000");

        return validResults.map(item => ({
            id: item.id,
            title: item.text,
            synonyms: item.date,
            image: item.image,
            url: item.link
        }));

    } catch (error) {
        console.error("Error en la búsqueda:", error.message);
        return [];
    }

}

async function getAnimeEpisodes(animeUrl){

    try {

        const fullUrl = animeUrl.startsWith('http') ? animeUrl : `https://www.animeid.tv${animeUrl}`;
        const episodes = [];

        // Obtener HTML principal
        const { data: mainHtml } = await axios.get(fullUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });

        const $ = cheerio.load(mainHtml);
        const animeId = $('#ord').attr('data-id');

        // Parse episodios en la página principal
        $('#listado li a').each((_, el) => {
            const epUrl = $(el).attr('href');
            episodes.push({
                title: $(el).text().trim(),
                url: `https://www.animeid.tv${epUrl}`
            });
        });

        // Buscar paginación adicional
        const totalPages = $('#paginas li a').filter((i, el) => /^\d+$/.test($(el).text())).length;

        // Extraer episodios de páginas adicionales
        for (let pag = 2; pag <= totalPages; pag++) {
            const ajaxUrl = `https://www.animeid.tv/ajax/caps?id=${animeId}&ord=DESC&pag=${pag}`;
            const { data: ajaxJson } = await axios.get(ajaxUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0',
                    'X-Requested-With': 'XMLHttpRequest'
                }
            });

            if (Array.isArray(ajaxJson.list)) {
                ajaxJson.list.forEach(item => {
                    episodes.push({
                        title: `Capítulo ${item.numero} ${item.date}`,
                        url: `https://www.animeid.tv/${item.href}`
                    });
                });
            }
        }

        return episodes;

    } catch (error) {

        console.error("Error al obtener episodios:", error.message);
        return [];

    }

};


module.exports = { 
    getWeeklyAnimes,
    getAnimeVideos,
    searchAnime,
    getAnimeEpisodes 
};