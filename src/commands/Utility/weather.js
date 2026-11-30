import { SlashCommandBuilder } from 'discord.js';
import { createV2Container, v2Message } from '../../utils/componentsV2.js';
import { logger } from '../../utils/logger.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { LookupError, LookupFailure, codeSpan, getJson, lookupFailureMessage, plainText } from '../../services/searchLookup.js';

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const SERVICE = 'The weather service';

// WMO weather interpretation codes, as Open-Meteo reports them.
const CONDITIONS = new Map([
    [0, 'Clear sky'], [1, 'Mainly clear'], [2, 'Partly cloudy'], [3, 'Overcast'],
    [45, 'Fog'], [48, 'Depositing rime fog'],
    [51, 'Light drizzle'], [53, 'Moderate drizzle'], [55, 'Dense drizzle'],
    [56, 'Light freezing drizzle'], [57, 'Dense freezing drizzle'],
    [61, 'Slight rain'], [63, 'Moderate rain'], [65, 'Heavy rain'],
    [66, 'Light freezing rain'], [67, 'Heavy freezing rain'],
    [71, 'Slight snow fall'], [73, 'Moderate snow fall'], [75, 'Heavy snow fall'], [77, 'Snow grains'],
    [80, 'Slight rain showers'], [81, 'Moderate rain showers'], [82, 'Violent rain showers'],
    [85, 'Slight snow showers'], [86, 'Heavy snow showers'],
    [95, 'Thunderstorm'], [96, 'Thunderstorm with slight hail'], [99, 'Thunderstorm with heavy hail'],
]);

export const describeWeatherCode = (code) => CONDITIONS.get(code) ?? 'Conditions not reported';

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

export default {
    data: new SlashCommandBuilder()
        .setName('weather')
        .setDescription('Get estimated current weather for a location')
        .addStringOption((option) =>
            option
                .setName('city')
                .setDescription("The city name, e.g., 'London' or 'Tokyo'")
                .setRequired(true)
                .setMinLength(2)
                .setMaxLength(100),
        )
        .addStringOption((option) => option.setName('location_id').setDescription('Location ID from an ambiguous search result').setRequired(false).setMaxLength(10)),

    async execute(interaction) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('Weather interaction defer failed', { userId: interaction.user.id, guildId: interaction.guildId, commandName: 'weather' });
            return;
        }

        const city = String(interaction.options.getString('city') ?? '').trim();
        if (city.length < 2 || city.length > 100) {
            return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: 'Please enter a city name of 2 to 100 characters.' });
        }

        const locationId = interaction.options.getString('location_id');
        if (locationId !== null && (typeof locationId !== 'string' || !/^[1-9]\d{0,9}$/.test(locationId))) {
            return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: 'Location ID must be a positive numeric ID from the location list.' });
        }

        let place;
        let current;
        let weatherData;
        try {
            const geoData = await getJson(`${GEOCODING_URL}?name=${encodeURIComponent(city)}&count=10&language=en&format=json`);
            const places = Array.isArray(geoData.results) ? geoData.results.filter((entry) => finite(entry?.latitude) && Math.abs(entry.latitude) <= 90 && finite(entry?.longitude) && Math.abs(entry.longitude) <= 180).slice(0, 10) : [];
            if (!places.length) {
                logger.info('Weather command - city not found', { userId: interaction.user.id, guildId: interaction.guildId });
                return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: `Could not find a location for ${codeSpan(city)}. Please check the spelling.` });
            }
            if (locationId) {
                const matches = places.filter(entry => Number.isSafeInteger(entry.id) && String(entry.id) === locationId);
                place = matches.length === 1 ? matches[0] : null;
                if (!place) return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: 'Location ID is not in the current search results. Search again and select an ID from the list.' });
            } else if (places.length > 1) {
                const choices = places.slice(0, 10).map(entry => {
                    const label = [entry.name, entry.admin1, entry.country].filter(v => typeof v === 'string' && v.trim()).map(v => plainText(v, 60)).join(', ') || 'Unknown location';
                    const id = Number.isSafeInteger(entry.id) && entry.id > 0 ? String(entry.id) : null;
                    return `- ${label} (${entry.latitude.toFixed(2)}, ${entry.longitude.toFixed(2)})${id ? ` — ID: ${id}` : ' — ID unavailable'}`;
                }).join('\n');
                return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: `Several locations match. Use /weather with the same city and a location_id from this list; no weather was requested:\n${choices}` });
            } else place = places[0];

            const params = new URLSearchParams({latitude:String(place.latitude),longitude:String(place.longitude),current:'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m',timezone:'auto'});
            weatherData = await getJson(`${WEATHER_URL}?${params}`);
            current = weatherData.current;
            if (weatherData.error || !finite(current?.temperature_2m)) throw new LookupError(LookupFailure.BAD_RESPONSE);
        } catch (error) {
            if (!(error instanceof LookupError)) throw error;
            logger.warn(`Weather lookup failed: ${error.message}`, { userId: interaction.user.id, guildId: interaction.guildId, reason: error.reason });
            return await replyUserError(interaction, { type: ErrorTypes.NETWORK, message: lookupFailureMessage(error, SERVICE) });
        }

        const where = [place.name, place.admin1, place.country].filter((part) => typeof part === 'string' && part.trim()).map((part) => plainText(part, 80)).join(', ');
        const fields = [{ name: 'Temperature', value: `${Math.round(current.temperature_2m)}°C`, inline: true }];
        if (finite(current.apparent_temperature)) fields.push({ name: 'Feels like', value: `${Math.round(current.apparent_temperature)}°C`, inline: true });
        if (finite(current.relative_humidity_2m) && current.relative_humidity_2m >= 0 && current.relative_humidity_2m <= 100) fields.push({ name: 'Humidity', value: `${Math.round(current.relative_humidity_2m)}%`, inline: true });
        if (finite(current.wind_speed_10m) && current.wind_speed_10m >= 0) fields.push({ name: 'Wind speed', value: `${Math.round(current.wind_speed_10m)} km/h`, inline: true });
        const interval = Number.isSafeInteger(current.interval) && current.interval > 0 && current.interval <= 86400 ? `preceding ${current.interval} seconds` : 'preceding interval; duration unavailable';
        if (finite(current.rain) && current.rain >= 0) fields.push({ name: 'Rain', value: `${current.rain} mm (${interval})`, inline: true });
        if (finite(current.precipitation) && current.precipitation >= 0) fields.push({ name: 'Total precipitation', value: `${current.precipitation} mm (${interval})`, inline: true });
        const localTime = typeof current.time === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(current.time) ? current.time.replace('T', ' ') : 'Time unavailable';
        const zone = typeof weatherData.timezone === 'string' && /^[A-Za-z0-9_+\-/]{1,80}$/.test(weatherData.timezone) ? weatherData.timezone : 'timezone unavailable';
        const container = createV2Container({
            title: `Weather in ${where || plainText(city, 100)}`,
            description: describeWeatherCode(current.weather_code),
            fields,
            footer: { text: `Open-Meteo | ${localTime} ${zone} | ${place.latitude.toFixed(2)}, ${place.longitude.toFixed(2)} | Model estimate, not guaranteed observation. For severe weather check official warnings.`, always: true },
        });

        await InteractionHelper.safeEditReply(interaction, v2Message([container]));
        logger.info('Weather command executed', { userId: interaction.user.id, guildId: interaction.guildId });
    },
};
