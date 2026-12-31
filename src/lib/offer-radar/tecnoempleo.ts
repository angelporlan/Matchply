import { load } from 'cheerio';
import { clean, join, normalizeMode, posting, salaryRange } from './posting';

// Province codes published at https://www.tecnoempleo.com/ofertas-empleo-rss.php.
// The source accepts several codes. Only send a single known code, never the free-text query.
const provinces = ['A Coruña', 'Álava', 'Albacete', 'Alicante', 'Almería', 'Asturias', 'Ávila', 'Badajoz',
  'Baleares', 'Barcelona', 'Bizkaia', 'Burgos', 'Cáceres', 'Cádiz', 'Cantabria', 'Castellón', 'Ceuta',
  'Ciudad Real', 'Córdoba', 'Cuenca', 'Gipuzkoa', 'Girona', 'Granada', 'Guadalajara', 'Huelva', 'Huesca',
  'Jaén', 'La Rioja', 'Las Palmas', 'León', 'Lugo', 'Lleida', 'Madrid', 'Málaga', 'Melilla', 'Murcia',
  'Navarra', 'Ourense', 'Palencia', 'Pontevedra', 'Salamanca', 'Sta. Cruz de Tenerife', 'Segovia', 'Sevilla',
  'Soria', 'Tarragona', 'Teruel', 'Toledo', 'Valencia', 'Valladolid', 'Zamora', 'Zaragoza'];
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const TECNO_RSS = 'https://www.tecnoempleo.com/alertas-empleo-rss.php';
export function tecnoFeed(location: string) {
  const index = provinces.findIndex(name => fold(name) === fold(location));
  return index < 0 ? TECNO_RSS : TECNO_RSS + '?pr=%2C' + (231 + index) + '%2C';
}

export function tecnoPosting(endpoint: string, title: string, url: string, date: string, description: string) {
  if (!/^https:\/\/www\.tecnoempleo\.com\/[^?#]+\/rf-[a-z0-9]+\/?$/i.test(url)) return null;
  const $ = load(description.slice(0, 60_000));
  const fields = new Map<string, string>();
  $('b,strong').each((_, node) => {
    const name = fold($(node).text()).replace(/:$/, '');
    const next = node.nextSibling;
    if (next?.type === 'text' && !fields.has(name)) fields.set(name, clean(next.data));
  });
  const code = new URL(endpoint).searchParams.get('pr')?.match(/^,(\d{3}),$/)?.[1];
  const province = fields.get('provincia') || '';
  const mode = normalizeMode(province);
  const known = code ? provinces[Number(code) - 231] : provinces.find(name => fold(name) === fold(province));
  const place = fields.get('poblacion');
  const rawSalary = fields.get('salario') ?? '';
  const annual = rawSalary.match(/^(\d+)\s*€\s*-\s*(\d+)\s*€\s*Bruto\/año$/i);
  return posting({ title, company: fields.get('empresa'), url, provider: 'Tecnoempleo', publishedAt: date,
    location: join([place, !mode ? province : '', known]), countries: known ? ['ES'] : [], workplace: mode,
    contract: fields.get('tipo de contrato'),
    ...(annual ? salaryRange(annual[1], annual[2], 'EUR', true) : { salary: /sin especificar/i.test(rawSalary) ? null : rawSalary }),
  });
}
