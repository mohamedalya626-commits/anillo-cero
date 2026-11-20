// Niveles de calidad gráfica. Se eligen en el menú y se aplican al empezar la
// partida: cambian el número de luces y de muestras, y hacerlo a media partida
// obligaría a recompilar todos los materiales.
//   pixelRatio: tope de densidad de píxel        msaa: muestras del lienzo de alto rango
//   bloom: escala de resolución del resplandor   finish: pase final (grano, viñeta, color)
//   lens / aberration: gotas en la lente y separación de color en los bordes
//   shadow: lado del mapa de sombras (0 = sin sombras), extent: semilado cubierto (m),
//   shadowEvery: cada cuántos fotogramas se redibuja
//   rain: fracción de las gotas (de WEATHER_LIMITS.rain)   splashes / sheets: salpicaduras y cortinas
//   lights: luces puntuales reales del reparto            cones: haces bajo las farolas
//   ripples: ondas animadas en los charcos
//   fx: fracción de las partículas de cada efecto (chispas, humo, salpicaduras)
//   reach: fracción del alcance al que se dibuja lo pequeño y mediano (matorrales, rocas, atrezo de calle)
//   reachLarge: lo mismo para los modelos grandes repetidos (árboles, colosos); los edificios no se recortan
//   texture: lado máximo de las texturas de los modelos (se aplica al cargar la página; js/assets.js)
export const QUALITY = {
  baja: {
    id: 'baja', label: 'baja', pixelRatio: 1, msaa: 0, bloom: 0.5, finish: false, lens: false, aberration: 0,
    shadow: 0, extent: 30, shadowEvery: 1, rain: 0.3, splashes: false, sheets: false, lights: 0, cones: false, ripples: false, fx: 0.5,
    reach: 0.5, reachLarge: 0.66, texture: 512,
  },
  media: {
    id: 'media', label: 'media', pixelRatio: 1.25, msaa: 2, bloom: 0.5, finish: true, lens: false, aberration: 0,
    shadow: 1024, extent: 34, shadowEvery: 2, rain: 0.5, splashes: true, sheets: true, lights: 3, cones: true, ripples: true, fx: 0.75,
    reach: 0.72, reachLarge: 0.84, texture: 1024,
  },
  alta: {
    id: 'alta', label: 'alta', pixelRatio: 1.5, msaa: 4, bloom: 1, finish: true, lens: true, aberration: 1,
    shadow: 2048, extent: 42, shadowEvery: 1, rain: 0.75, splashes: true, sheets: true, lights: 6, cones: true, ripples: true, fx: 1,
    reach: 1, reachLarge: 1, texture: 1024,
  },
  ultra: {
    id: 'ultra', label: 'ultra', pixelRatio: 2, msaa: 4, bloom: 1, finish: true, lens: true, aberration: 1,
    shadow: 4096, extent: 46, shadowEvery: 1, rain: 1, splashes: true, sheets: true, lights: 8, cones: true, ripples: true, fx: 1,
    reach: 1, reachLarge: 1, texture: 2048,
  },
};
export const QUALITY_ORDER = ['baja', 'media', 'alta', 'ultra'];
export const QUALITY_DEFAULT = 'alta';

export function getQuality(id) { return QUALITY[id] || QUALITY[QUALITY_DEFAULT]; }

export function nextQuality(id) {
  return QUALITY_ORDER[(QUALITY_ORDER.indexOf(getQuality(id).id) + 1) % QUALITY_ORDER.length];
}

// Ajustes guardados por versiones anteriores: `fx: false` era «gráficos básicos».
export function migrateQuality(saved) {
  if (saved && QUALITY[saved.quality]) return saved.quality;
  return saved && saved.fx === false ? 'baja' : QUALITY_DEFAULT;
}
