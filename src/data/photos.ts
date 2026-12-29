// All site photos: resized copies in src/assets/photos/ (originals are archived outside the repo).
// Astro builds WebP sizes at build time. `use` decides where each photo appears:
// 'hero' = homepage background (dark tones, texture, negative space left side),
// 'gallery' = Studio photo gallery, shown uncropped.
import type { ImageMetadata } from 'astro';
import claytonkoaSunset from '../assets/photos/claytonkoa-sunset2.jpg';
import deer from '../assets/photos/deer.jpg';
import nycBw from '../assets/photos/nyc-bw.jpg';
import nycBwGray from '../assets/photos/nyc-bw-gray.jpg';
import illustration from '../assets/photos/rgc-graphic-illustartion.jpg';
import coolBeck from '../assets/photos/cool-beck.jpg';
import firepitArtsy from '../assets/photos/firepit-artsy.jpg';
import butlerDays from '../assets/photos/cwh-butler-days-2.jpg';
import butlerDaysBg from '../assets/photos/cwh-butler-days-2-bg.jpg';
import fireworks from '../assets/photos/fireworks.jpg';
import fireworksBg from '../assets/photos/fireworks-bg.jpg';
import diamonds from '../assets/photos/nyc-diamonds.jpg';
import diamondsHero from '../assets/photos/nyc-diamonds-hero.jpg';
import nycFunnel from '../assets/photos/nyc-funnel.jpg';
import qRace from '../assets/photos/q-race.jpg';
import skyDome1 from '../assets/photos/sky-dome-1.jpg';
import skyDome2 from '../assets/photos/sky-dome-2.jpg';
import skyDome2Bg from '../assets/photos/sky-dome-2-bg.jpg';
import skyDome3 from '../assets/photos/sky-dome-3.jpg';
import skyDome3Bg from '../assets/photos/sky-dome-3-bg.jpg';
import wetLeg from '../assets/photos/wetleg.jpg';
import wetLegBg from '../assets/photos/wetleg-bg.jpg';
import claytonkoaSunsetAlt from '../assets/photos/claytonkoa-sunset.jpg';
import firepit from '../assets/photos/firepit.jpg';
// Dec 2026 batch
import backyardDogHowling from '../assets/photos/backyard-dog-howling.jpg';
import orangeOceanSunset from '../assets/photos/orange-ocean-sunset.jpg';
import moonCloudedSky from '../assets/photos/moon-clouded-sky.jpg';
import womanDogBeach from '../assets/photos/woman-dog-beach.jpg';
import rockyEveningShore from '../assets/photos/rocky-evening-shore.jpg';
import orangeRaincoatFisher from '../assets/photos/orange-raincoat-fisher.jpg';
import snowyForestHiker from '../assets/photos/snowy-forest-hiker.jpg';
import dogInFreshSnow from '../assets/photos/dog-in-fresh-snow.jpg';
import dogSummitSunset from '../assets/photos/dog-summit-sunset.jpg';
import snowySummitWalk from '../assets/photos/snowy-summit-walk.jpg';
import silhouetteSnowHike from '../assets/photos/silhouette-snow-hike.jpg';
import sunsetLitSnowRidge from '../assets/photos/sunset-lit-snow-ridge.jpg';
import pinkSkyCityView from '../assets/photos/pink-sky-city-view.jpg';
import duskSnowyFoothills from '../assets/photos/dusk-snowy-foothills.jpg';
import snowyTrailTwilight from '../assets/photos/snowy-trail-twilight.jpg';
import blurredDogSnow from '../assets/photos/blurred-dog-snow.jpg';
import goldenDogSnowAbove from '../assets/photos/golden-dog-snow-above.jpg';
import firepitNightGathering from '../assets/photos/firepit-night-gathering.jpg';
import blueLitCampfire from '../assets/photos/blue-lit-campfire.jpg';
import campfireTwilight from '../assets/photos/campfire-twilight.jpg';
import packedConcertCrowd from '../assets/photos/packed-concert-crowd.jpg';
import singerUnderSpotlights from '../assets/photos/singer-under-spotlights.jpg';
import sunsetRoadSilhouette from '../assets/photos/sunset-road-silhouette.jpg';
import coralCloudSunset from '../assets/photos/coral-cloud-sunset.jpg';
import dogUnderPines from '../assets/photos/dog-under-pines.jpg';
import fieryMountainClouds from '../assets/photos/fiery-mountain-clouds.jpg';
import dimMountainDusk from '../assets/photos/dim-mountain-dusk.jpg';
import sunlitSnowGrove from '../assets/photos/sunlit-snow-grove.jpg';
import woodlandTrail from '../assets/photos/woodland-trail.jpg';
import sunlitShadeTrees from '../assets/photos/sunlit-shade-trees.jpg';
import snowCoveredRidge from '../assets/photos/snow-covered-ridge.jpg';
import snowyCliffHikers from '../assets/photos/snowy-cliff-hikers.jpg';
import tropicalGardenPath from '../assets/photos/tropical-garden-path.jpg';
import glowingLatticeCeiling from '../assets/photos/glowing-lattice-ceiling.jpg';
import hammockAtSunset from '../assets/photos/hammock-at-sunset.jpg';
import balconyOceanSunset from '../assets/photos/balcony-ocean-sunset.jpg';
import geyserEruption from '../assets/photos/geyser-eruption.jpg';
import woodlandStoneCircle from '../assets/photos/woodland-stone-circle.jpg';
import crescentCityDusk from '../assets/photos/crescent-city-dusk.jpg';
import playfulDogsTangle from '../assets/photos/playful-dogs-tangle.jpg';
import pastelCloudSunset from '../assets/photos/pastel-cloud-sunset.jpg';
import benchTree from '../assets/photos/bench-tree.jpg';
import gardenStairwaySunset from '../assets/photos/garden-stairway-sunset.jpg';
import frozenWaterfallHiker from '../assets/photos/frozen-waterfall-hiker.jpg';
import frostedValleyDawn from '../assets/photos/frosted-valley-dawn.jpg';
import snowyRoadTracks from '../assets/photos/snowy-road-tracks.jpg';
import alpineTrailMountains from '../assets/photos/alpine-trail-mountains.jpg';
import redLitConcert from '../assets/photos/red-lit-concert.jpg';
import blueLitConcertCrowd from '../assets/photos/blue-lit-concert-crowd.jpg';
import purpleConcertLights from '../assets/photos/purple-concert-lights.jpg';
import gumWallTexture from '../assets/photos/gum-wall-texture.jpg';
import illuminatedLatticeArch from '../assets/photos/illuminated-lattice-arch.jpg';
import moonlitCampfire from '../assets/photos/moonlit-campfire.jpg';
import gardenFirelight from '../assets/photos/garden-firelight.jpg';
import blurredDogsNight from '../assets/photos/blurred-dogs-night.jpg';
import blueLitUrbanPassage from '../assets/photos/blue-lit-urban-passage.jpg';
import glowingRabbitInstallation from '../assets/photos/glowing-rabbit-installation.jpg';
import neonOrbInstallation from '../assets/photos/neon-orb-installation.jpg';
import chocolateDippedStrawberries from '../assets/photos/chocolate-dipped-strawberries.jpg';
import pinkCloudsAtSunset from '../assets/photos/pink-clouds-at-sunset.jpg';
import dogsInFreshSnow from '../assets/photos/dogs-in-fresh-snow.jpg';
import snowCoveredForestTrail from '../assets/photos/snow-covered-forest-trail.jpg';
import bryceCanyonHoodoos from '../assets/photos/bryce-canyon-hoodoos.jpg';
import redRockCaveWindow from '../assets/photos/red-rock-cave-window.jpg';
import sleepyDogAndBokeh from '../assets/photos/sleepy-dog-and-bokeh.jpg';
import sunlitNeighborhoodWalk from '../assets/photos/sunlit-neighborhood-walk.jpg';
import wildflowerForestPath from '../assets/photos/wildflower-forest-path.jpg';
import hikerInGreenValley from '../assets/photos/hiker-in-green-valley.jpg';
import sandyShoreFootprints from '../assets/photos/sandy-shore-footprints.jpg';
import palmLinedNightStreet from '../assets/photos/palm-lined-night-street.jpg';
import peachPeonyCloseup from '../assets/photos/peach-peony-closeup.jpg';
import ivoryPeonyBloom from '../assets/photos/ivory-peony-bloom.jpg';
import autumnMountainClouds from '../assets/photos/autumn-mountain-clouds.jpg';
import skierThroughPowder from '../assets/photos/skier-through-powder.jpg';
import rainyWilliamsburgWaterfront from '../assets/photos/rainy-williamsburg-waterfront.jpg';

export type PhotoUse = 'hero' | 'gallery';

export interface Photo {
  image: ImageMetadata;
  alt: string;
  use: PhotoUse[];
  /** Hero only: crop focus as [x%, y%] from top-left, like background-position. Default centre. */
  focus?: [number, number];
  location?: string;
  year?: string;
  /** Gallery only: shown in the main grid, in this order (1 = first). Others appear in Explore. */
  featured?: number;
}

/** What the hero needs from a photo */
export type HeroPhoto = Pick<Photo, 'image' | 'alt' | 'focus'>;

export const photos: Photo[] = [
  { image: claytonkoaSunset, alt: 'Claytonkoa sunset', use: ['hero', 'gallery'], featured: 4 },
  { image: deer, alt: 'Deer on hill', use: ['hero', 'gallery'], featured: 2, location: 'Mount Hood', year: '2023' },
  { image: nycBw, alt: 'NYC black and white', use: ['hero'] },
  { image: nycBwGray, alt: 'Rain-wet Manhattan sidewalk in black and white, pedestrians beneath trees and fog-topped towers', use: ['gallery'] },
  { image: illustration, alt: 'Artist illustration', use: ['hero'] },
  { image: coolBeck, alt: 'Abstract image', use: ['hero'] },
  { image: firepitArtsy, alt: 'Fancy fire', use: ['hero', 'gallery'], featured: 9 },
  { image: butlerDaysBg, alt: 'Ferris wheel lit up at dusk over a fair crowd', use: ['hero'] },
  { image: butlerDays, alt: 'Ferris wheel lit up at dusk over a fair crowd', use: ['gallery'], featured: 5 },
  { image: fireworksBg, alt: 'Streaks of red, white and blue firework light in a night sky', use: ['hero'] },
  { image: fireworks, alt: 'Streaks of firework light over a dark hillside', use: ['gallery'], featured: 30 },
  { image: diamondsHero, alt: 'Glowing diamond lanterns reflected in a mirrored room', use: ['hero'] },
  { image: diamonds, alt: 'Red, orange and violet diamond lanterns fill a mirrored room', use: ['gallery'], featured: 1, year: '2025' },
  { image: nycFunnel, alt: 'Purple mist funnel falling from a ceiling light', use: ['hero', 'gallery'], featured: 12, focus: [50, 20] },
  { image: qRace, alt: 'Cyclist racing toward the camera in black and white', use: ['hero'], focus: [50, 28] },
  { image: skyDome1, alt: 'Inside a glass geodesic dome at dusk', use: ['gallery'], featured: 29 },
  { image: skyDome2Bg, alt: 'Dome and mountain silhouetted under a crescent moon', use: ['hero'] },
  { image: skyDome2, alt: 'Dome and mountain silhouetted under a crescent moon', use: ['gallery'] },
  { image: skyDome3Bg, alt: 'Glass geodesic domes under a purple sunset', use: ['hero'] },
  { image: skyDome3, alt: 'Glass geodesic domes under a purple sunset', use: ['gallery'], featured: 16 },
  { image: wetLegBg, alt: 'Band on a hazy stage under purple spotlights', use: ['hero'] },
  { image: wetLeg, alt: 'Band on a hazy stage under purple spotlights', use: ['gallery'], featured: 22 },
  { image: claytonkoaSunsetAlt, alt: 'Claytonkoa sunset', use: ['gallery'], featured: 26, location: 'Portland, Oregon', year: '2024' },
  { image: firepit, alt: 'Campfire at night', use: ['gallery'], location: 'Mount Hood', year: '2023' },
  // Dec 2026 batch
  { image: backyardDogHowling, alt: 'Golden dog howling in a grassy backyard beneath palm trees', use: ['gallery'], year: '2022' },
  { image: womanDogBeach, alt: 'Woman and dog stroll through reflective surf beneath heavy clouds', use: ['gallery'] },
  { image: sandyShoreFootprints, alt: 'Footprints and pawprints cross softly lit beach sand', use: ['gallery'], year: '2022' },
  { image: orangeOceanSunset, alt: 'Orange sunset glows over dark waves and reflective wet sand', use: ['gallery'], featured: 23 },
  { image: rockyEveningShore, alt: 'Dark shoreline rocks frame blue waves under a fading sunset', use: ['gallery'] },
  { image: moonCloudedSky, alt: 'Small bright moon shines above blue-gray evening clouds', use: ['gallery'] },
  { image: orangeRaincoatFisher, alt: 'Fisher in a bright orange raincoat beside a misty bridge', use: ['gallery'], featured: 13, year: '2019' },
  { image: snowyForestHiker, alt: 'Hiker follows a snowy woodland trail beneath frosted branches', use: ['gallery'], featured: 17 },
  { image: dogInFreshSnow, alt: 'Snow-speckled black and tan dog steps through deep white snow', use: ['gallery'], featured: 7 },
  { image: dogSummitSunset, alt: 'Golden dog bounds across a snowy summit in warm sunset light', use: ['gallery'], year: '2023' },
  { image: snowySummitWalk, alt: 'Hiker and dog cross a snowy ridge beneath glowing sunset clouds', use: ['gallery'], featured: 25, year: '2023' },
  { image: silhouetteSnowHike, alt: 'Hiker walks across a snowy ridge toward a golden sunset', use: ['gallery'], featured: 8, year: '2023' },
  { image: sunsetLitSnowRidge, alt: 'Warm sunset illuminates a snowy ridge beneath a deep blue sky', use: ['gallery'], year: '2023' },
  { image: pinkSkyCityView, alt: 'Pink evening clouds glow above snow-covered hills and rooftops', use: ['gallery'], year: '2023' },
  { image: duskSnowyFoothills, alt: 'Snowy foothills and dark trees beneath a pastel dusk sky', use: ['gallery'], year: '2023' },
  { image: snowyTrailTwilight, alt: 'Snow-covered hillside trail descends beneath lavender evening clouds', use: ['gallery'], year: '2023' },
  { image: blurredDogSnow, alt: 'Golden dog blurs across a dim snowy trail', use: ['gallery'], year: '2023' },
  { image: goldenDogSnowAbove, alt: 'Golden dog noses into fresh snow among pawprints, seen from above', use: ['gallery'], year: '2023' },
  { image: firepitNightGathering, alt: 'Bright firepit lights a shadowy clearing beneath vivid blue trees', use: ['gallery'], year: '2023' },
  { image: blueLitCampfire, alt: 'Campfire and stone seating glow beneath blue-lit trees at night', use: ['gallery'], featured: 20, year: '2023' },
  { image: campfireTwilight, alt: 'Campfire glows among dark trees beneath a deep blue evening sky', use: ['gallery'], year: '2023' },
  { image: packedConcertCrowd, alt: 'Packed crowd watches a band beneath vivid purple and blue stage lights', use: ['gallery'], year: '2023' },
  { image: singerUnderSpotlights, alt: 'Expressive singer performs beside a drummer in vivid blue stage light', use: ['gallery'], year: '2023' },
  { image: sunsetRoadSilhouette, alt: 'Quiet road leads toward a glowing orange sunset between dark trees', use: ['gallery'], year: '2023' },
  { image: coralCloudSunset, alt: 'Coral clouds glow above a dark tree line at sunset', use: ['gallery'], year: '2023' },
  { image: dogUnderPines, alt: 'Golden retriever sits beneath tall pines on a sunny street', use: ['gallery'], year: '2023' },
  { image: fieryMountainClouds, alt: 'Bright orange sunset burns beneath heavy clouds over a dark mountain ridge', use: ['gallery'], featured: 18, year: '2023' },
  { image: dimMountainDusk, alt: 'Last pale light outlines distant mountains beneath dark evening clouds', use: ['gallery'], year: '2023' },
  { image: sunlitSnowGrove, alt: 'Low winter sun shines through bare trees across fresh snow', use: ['gallery'], year: '2012' },
  { image: woodlandTrail, alt: 'Narrow dirt trail winds through a cool, shaded green woodland', use: ['gallery'], year: '2012' },
  { image: sunlitShadeTrees, alt: 'Sunlight filters through dense leafy trees onto a quiet green grove', use: ['gallery'], year: '2012' },
  { image: snowCoveredRidge, alt: 'Snow-covered rocky ridge rises above frosted shrubs in misty light', use: ['gallery'], year: '2024' },
  { image: snowyCliffHikers, alt: 'Hiker and dog climb a snowy trail beside a steep rocky cliff', use: ['gallery'], year: '2024' },
  { image: tropicalGardenPath, alt: 'Sunlit stone path winds through lush palms and colorful tropical plants', use: ['gallery'], year: '2024' },
  { image: glowingLatticeCeiling, alt: 'Red-orange lattice pavilion arches overhead against a dark night sky', use: ['gallery'], featured: 3, year: '2024' },
  { image: hammockAtSunset, alt: 'Woven hammock hangs beneath a shaded terrace beside a pastel sunset', use: ['gallery'], year: '2024' },
  { image: balconyOceanSunset, alt: 'Woman standing on a balcony above a calm ocean at sunset', use: ['gallery'], year: '2024' },
  { image: geyserEruption, alt: 'Towering geyser plume rises into a pale blue sky', use: ['gallery'], year: '2012' },
  { image: woodlandStoneCircle, alt: 'Rustic stone circle nestled beneath leafy trees in cool light', use: ['gallery'], year: '2024' },
  { image: crescentCityDusk, alt: 'Crescent moon hangs above glowing city lights at dusk', use: ['gallery'], year: '2023' },
  { image: playfulDogsTangle, alt: 'Two fluffy dogs tumble together playfully in warm sunlight', use: ['gallery'], year: '2024' },
  { image: pastelCloudSunset, alt: 'Pink and lavender clouds glow over a darkening landscape', use: ['gallery'], year: '2024' },
  { image: benchTree, alt: 'Turquoise bench with green cushions sits before a pine tree and rocky hillside', use: ['gallery'], featured: 15, year: '2022' },
  { image: gardenStairwaySunset, alt: 'Stone steps descend through a garden beneath peach sunset clouds', use: ['gallery'], year: '2024' },
  { image: frozenWaterfallHiker, alt: 'Hiker pauses beside a frozen waterfall in a snowy forest', use: ['gallery'], year: '2024' },
  { image: frostedValleyDawn, alt: 'Blue twilight settles over a quiet frost-covered valley', use: ['gallery'], year: '2025' },
  { image: snowyRoadTracks, alt: 'Curving tire tracks cross a snow-covered road beneath frosted trees', use: ['gallery'], featured: 11, year: '2025' },
  { image: alpineTrailMountains, alt: 'Winding trail leads toward snowy mountains under bright clouds', use: ['gallery'], year: '2014' },
  { image: redLitConcert, alt: 'Rock musicians perform beneath intense red stage lights', use: ['gallery'], featured: 31, year: '2025' },
  { image: blueLitConcertCrowd, alt: 'Concert crowd watches musicians through blue stage haze', use: ['gallery'], year: '2025' },
  { image: purpleConcertLights, alt: 'Purple and blue spotlights illuminate a crowded concert', use: ['gallery'], year: '2025' },
  { image: gumWallTexture, alt: 'Dense patchwork of colorful chewed gum fills the frame', use: ['gallery'], featured: 32, year: '2014' },
  { image: illuminatedLatticeArch, alt: 'Sculptural lattice arch glows warmly against the night sky', use: ['gallery'], year: '2025' },
  { image: moonlitCampfire, alt: 'Campfire warms a seated figure beneath trees and a bright moon', use: ['gallery'], year: '2025' },
  { image: gardenFirelight, alt: 'Small garden campfire glows among twisting trees in deep darkness', use: ['gallery'], year: '2025' },
  { image: blurredDogsNight, alt: 'Two dogs blur together on a stone ledge under colored lights', use: ['gallery'], year: '2025' },
  { image: blueLitUrbanPassage, alt: 'Blue lights trace a covered urban walkway at night', use: ['gallery'], featured: 33, year: '2025' },
  { image: glowingRabbitInstallation, alt: 'Silhouette stands before a giant glowing white rabbit', use: ['gallery'], featured: 19, year: '2025' },
  { image: neonOrbInstallation, alt: 'Vivid blue and magenta circular light glows in darkness', use: ['gallery'], featured: 6, year: '2025' },
  { image: chocolateDippedStrawberries, alt: 'Rows of chocolate-dipped strawberries cooling on a baking mat', use: ['gallery'], year: '2026' },
  { image: pinkCloudsAtSunset, alt: 'Pink sunset clouds glow above a dark tree line', use: ['gallery'], year: '2026' },
  { image: dogsInFreshSnow, alt: 'Two dogs stand amid fresh snow in a quiet forest', use: ['gallery'], year: '2016' },
  { image: snowCoveredForestTrail, alt: 'Snow blankets a winding trail through bare winter trees', use: ['gallery'], year: '2016' },
  { image: bryceCanyonHoodoos, alt: 'Warm sunlight illuminates towering red rock hoodoos', use: ['gallery'], featured: 10, year: '2026' },
  { image: redRockCaveWindow, alt: 'Orange rock frames hikers beneath a bright blue sky', use: ['gallery'], year: '2026' },
  { image: sleepyDogAndBokeh, alt: 'Sleepy brown dog rests beneath warm golden lights', use: ['gallery'], featured: 14, year: '2026' },
  { image: sunlitNeighborhoodWalk, alt: 'Low evening sun shines down a quiet tree-lined street', use: ['gallery'], year: '2022' },
  { image: wildflowerForestPath, alt: 'Yellow wildflowers border a narrow trail in shady woods', use: ['gallery'], year: '2022' },
  { image: hikerInGreenValley, alt: 'Lone hiker follows a trail through a forested valley', use: ['gallery'], year: '2022' },
  { image: palmLinedNightStreet, alt: 'Tall palm silhouettes rise into a deep blue twilight sky', use: ['gallery'], featured: 28, year: '2022' },
  { image: peachPeonyCloseup, alt: 'Soft peach petals surround the golden center of a peony', use: ['gallery'], featured: 24, year: '2017' },
  { image: ivoryPeonyBloom, alt: 'Ivory peony opens in soft natural light', use: ['gallery'], year: '2017' },
  { image: autumnMountainClouds, alt: 'Sunlit autumn foliage climbs a rocky slope beneath clouds', use: ['gallery'], featured: 27, year: '2017' },
  { image: skierThroughPowder, alt: 'Skier bursts through a cloud of bright powder snow', use: ['gallery'], featured: 21, year: '2024' },
  { image: rainyWilliamsburgWaterfront, alt: 'Rain-darkened waterfront leads toward the Williamsburg Bridge', use: ['gallery'], year: '2019' },
];

export const heroPhotos: HeroPhoto[] = photos.filter((p) => p.use.includes('hero'));
const rank = (p: Photo) => p.featured ?? Infinity;
/** Featured photos first (by rank), then the rest in list order */
export const galleryPhotos: Photo[] = photos
  .filter((p) => p.use.includes('gallery'))
  .map((p, i) => ({ p, i }))
  .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
  .map(({ p }) => p);
export const featuredCount = galleryPhotos.filter((p) => p.featured).length;
