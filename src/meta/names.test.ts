import { describe, expect, it } from 'vitest';
import { DEFAULT_NAMES, NAME_MAX_LENGTH, randomDefaultName, sanitizeName } from './names';
import { seededRandom } from './test-helpers';

const graphemes = (text: string): string[] =>
  Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);

describe('sanitizeName', () => {
  it('deja en paz los nombres normales', () => {
    for (const name of ['Ana', 'Peón Rebelde', 'José María', 'Ñandú_77', 'x', 'El-Rey.2', '¡Olé!', 'Zoë', '李小龍', 'Владимир']) {
      expect(sanitizeName(name)).toBe(name);
    }
  });

  it('recorta los extremos y colapsa los espacios (también tabuladores, saltos de línea y espacios raros)', () => {
    expect(sanitizeName('   Ana   ')).toBe('Ana');
    expect(sanitizeName('Ana     Luz')).toBe('Ana Luz');
    expect(sanitizeName('Ana\n\nLuz')).toBe('Ana Luz');
    expect(sanitizeName('\tAna\r\nLuz\t')).toBe('Ana Luz');
    expect(sanitizeName('Ana  　Luz')).toBe('Ana Luz');
  });

  it('corta a 16 caracteres y no deja un espacio colgando al final', () => {
    expect(sanitizeName('abcdefghijklmnopqrstuvwxyz')).toBe('abcdefghijklmnop');
    expect(sanitizeName('abcdefghijklmnopqrstuvwxyz')).toHaveLength(NAME_MAX_LENGTH);
    expect(sanitizeName('Gran Maestro de la Arena')).toBe('Gran Maestro de');
    expect(sanitizeName('á'.repeat(40))).toBe('á'.repeat(16));
  });

  it('quita los caracteres de control', () => {
    expect(sanitizeName('A\u0000n\u0007a\u001B[31m')).toBe('Ana[31m');
    expect(sanitizeName('Ana\u007F\u0080\u009F')).toBe('Ana');
    // eslint-disable-next-line no-control-regex
    expect(/[\u0000-\u001F\u007F-\u009F]/.test(sanitizeName('\u0001\u0002a\u0003b\u0004'))).toBe(false);
  });

  it('quita lo invisible que sirve para suplantar o descolocar: dirección del texto, ancho cero, BOM', () => {
    expect(sanitizeName('Ana‮gnp.exe')).toBe('Anagnp.exe');
    expect(sanitizeName('⁦Ana⁩')).toBe('Ana');
    expect(sanitizeName('A​n⁠a﻿')).toBe('Ana');
    expect(sanitizeName('‎‏Ana؜')).toBe('Ana');
    expect(sanitizeName('Ana­')).toBe('Ana');
  });

  it('un nombre sin nada visible se queda vacío', () => {
    for (const blank of ['', '   ', '\n\t', '​​', '‍', 'ㅤㅤ', '⠀', 'ﾠ ᅟ', '́́', '͏', '\u0000']) {
      expect(sanitizeName(blank)).toBe('');
    }
  });

  it('respeta los emojis: no los parte y cada uno cuenta como un carácter', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(sanitizeName(`Rey ${family}`)).toBe(`Rey ${family}`);
    expect(sanitizeName('🔥'.repeat(30))).toBe('🔥'.repeat(16));
    expect(sanitizeName('👍🏽'.repeat(30))).toBe('👍🏽'.repeat(16));
    expect(sanitizeName('🇪🇸 Campeón')).toBe('🇪🇸 Campeón');
    expect(sanitizeName('🏴󠁧󠁢󠁳󠁣󠁴󠁿 Nessie')).toBe('🏴󠁧󠁢󠁳󠁣󠁴󠁿 Nessie');
    // Nunca queda medio emoji.
    for (const part of graphemes(sanitizeName(`${'ab'.repeat(7)}a${family}${family}`))) {
      expect(part === family || part.length === 1).toBe(true);
    }
  });

  it('limita el tamaño real aunque cada «carácter» sea una ristra de emojis unidos', () => {
    const family = '👨‍👩‍👧‍👦'; // 11 unidades UTF-16
    const name = sanitizeName(family.repeat(16));
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name).toBe(family.repeat(5));
    // Una cadena interminable unida con ZWJ es un solo grafema: no cabe y no se cuela.
    const chain = Array.from({ length: 200 }, () => '👨').join('‍');
    expect(sanitizeName(chain).length).toBeLessThanOrEqual(64);
    expect(sanitizeName(`Ana ${chain}`)).toBe('Ana');
  });

  it('frena el texto «zalgo»: como mucho 3 marcas apiladas por letra', () => {
    const zalgo = `Z${'́'.repeat(40)}a${'̣'.repeat(40)}l`;
    const clean = sanitizeName(zalgo);
    expect((clean.match(/\p{M}/gu) ?? []).length).toBeLessThanOrEqual(6);
    expect(clean.normalize('NFD').replace(/\p{M}/gu, '')).toBe('Zal');
    // Los acentos normales (precompuestos o no) se conservan, ya normalizados.
    expect(sanitizeName('José')).toBe('José');
    expect(sanitizeName('Việt')).toBe('Việt');
  });

  it('aguanta entradas que no son texto, enormes o con pares subrogados rotos', () => {
    for (const weird of [undefined, null, 42, {}, [], true, () => 'x']) {
      expect(sanitizeName(weird as unknown as string)).toBe('');
    }
    expect(sanitizeName('a'.repeat(1_000_000))).toBe('a'.repeat(16));
    expect(sanitizeName(`${' '.repeat(100_000)}Ana`)).toBe('');
    expect(sanitizeName('Ana\uD83D')).toBe('Ana');
    expect(sanitizeName('\uDC00Ana\uD800 Luz')).toBe('Ana Luz');
    expect(sanitizeName('Ana')).toBe('Ana');
  });

  it('el atajo para nombres ASCII ya limpios da lo mismo que el camino completo', () => {
    const random = seededRandom(31);
    const alphabet = 'abcXYZ019 _-.!~@#  ';
    let shortcuts = 0;
    for (let i = 0; i < 5000; i++) {
      let raw = '';
      const length = Math.floor(random() * 20);
      for (let j = 0; j < length; j++) raw += alphabet[Math.floor(random() * alphabet.length)];
      const direct = sanitizeName(raw);
      // Un espacio delante obliga a pasar por el camino completo, que luego lo recorta.
      expect(sanitizeName(` ${raw}`)).toBe(direct);
      expect(sanitizeName(`${raw}\u200B`)).toBe(direct);
      if (direct === raw && raw !== '') shortcuts++;
    }
    expect(shortcuts).toBeGreaterThan(500);
  });

  it('fuzz: nunca lanza, es idempotente y siempre cumple los límites', () => {
    const random = seededRandom(1234);
    const pools = [
      () => String.fromCharCode(Math.floor(random() * 0x250)), // latín + controles C0/C1
      () => String.fromCharCode(0x2000 + Math.floor(random() * 0x70)), // espacios y formato
      () => String.fromCharCode(0x300 + Math.floor(random() * 0x70)), // marcas combinables
      () => String.fromCharCode(0xd800 + Math.floor(random() * 0x800)), // subrogados sueltos
      () => String.fromCodePoint(0x1f300 + Math.floor(random() * 0x300)), // emojis
      () => String.fromCodePoint(Math.floor(random() * 0x10ffff)), // cualquier cosa
      () => ' ',
      () => '‍',
      () => 'abcXYZñç'[Math.floor(random() * 8)],
    ];
    for (let i = 0; i < 4000; i++) {
      let raw = '';
      const length = Math.floor(random() * 60);
      for (let j = 0; j < length; j++) raw += pools[Math.floor(random() * pools.length)]();
      const clean = sanitizeName(raw);
      expect(sanitizeName(clean)).toBe(clean);
      expect(clean.length).toBeLessThanOrEqual(64);
      expect(graphemes(clean).length).toBeLessThanOrEqual(NAME_MAX_LENGTH);
      expect(clean).toBe(clean.trim());
      // eslint-disable-next-line no-control-regex
      expect(/[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩]| {2}/.test(clean)).toBe(false);
      expect(/\p{Cs}/u.test(clean)).toBe(false); // sin mitades sueltas de un par subrogado
      if (clean !== '') expect(/[\p{L}\p{N}\p{P}\p{S}]/u.test(clean)).toBe(true);
    }
  });
});

describe('randomDefaultName', () => {
  it('con el mismo azar da el mismo nombre', () => {
    expect(randomDefaultName(seededRandom(5))).toBe(randomDefaultName(seededRandom(5)));
    expect(randomDefaultName(() => 0)).toBe(DEFAULT_NAMES[0]);
    expect(randomDefaultName(() => 0.999999)).toBe(DEFAULT_NAMES[DEFAULT_NAMES.length - 1]);
    expect(DEFAULT_NAMES).toContain(randomDefaultName());
  });

  it('hay variedad de sobra y están los de muestra', () => {
    expect(new Set(DEFAULT_NAMES).size).toBe(DEFAULT_NAMES.length);
    expect(DEFAULT_NAMES.length).toBeGreaterThan(250);
    for (const sample of ['Peón Rebelde', 'Torre Turbia', 'Alfil Fugaz', 'Dama Bravucona', 'Rey Gruñón']) {
      expect(DEFAULT_NAMES).toContain(sample);
    }
    const random = seededRandom(99);
    const drawn = new Set(Array.from({ length: 500 }, () => randomDefaultName(random)));
    expect(drawn.size).toBeGreaterThan(150);
  });

  it('el adjetivo concuerda con la pieza', () => {
    expect(DEFAULT_NAMES).not.toContain('Torre Turbio');
    expect(DEFAULT_NAMES).not.toContain('Dama Pícaro');
    expect(DEFAULT_NAMES).not.toContain('Peón Turbia');
    expect(DEFAULT_NAMES).toContain('Dama Pícara');
    expect(DEFAULT_NAMES).toContain('Caballo Zurdo');
  });

  it('todos caben y pasan el saneado sin cambios', () => {
    for (const name of DEFAULT_NAMES) {
      expect(name.length).toBeLessThanOrEqual(NAME_MAX_LENGTH);
      expect(sanitizeName(name)).toBe(name);
      expect(name).toMatch(/^\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+$/u);
    }
  });

  it('un generador de azar roto no lo rompe', () => {
    for (const broken of [() => 1, () => 7.5, () => -0.2, () => Number.NaN, () => Number.POSITIVE_INFINITY, () => undefined as unknown as number]) {
      expect(DEFAULT_NAMES).toContain(randomDefaultName(broken));
    }
  });
});
