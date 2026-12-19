// Thin React wrapper. Written without JSX so this file is plain JavaScript.
import React, { useEffect, useRef } from 'react';
import { getHeroFacts } from './heroFacts.js';
import { mountHero3D } from './mountHero3D.js';
import './hero3d.css';

export default function Hero3D({ asOfIso, lang = 'en', t = (s) => s }) {
  const ref = useRef(null);
  useEffect(() => {
    const facts = getHeroFacts(asOfIso);
    facts.faces = facts.faces.map((f) => ({ big: t(f.big), small: t(f.small) }));
    return mountHero3D(ref.current, facts);
  }, [asOfIso, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = React.createElement;
  return h('section', { className: 'h3d-band', 'aria-label': t('The rules AIME checks for you') },
    h('div', { className: 'h3d-inner' },
      h('div', null,
        h('div', { className: 'h3d-eyebrow' }, t('MSME payment protection')),
        h('h2', { className: 'h3d-title' }, t('Know the rules before you say YES.')),
        h('p', { className: 'h3d-copy' }, t('AIME checks every order against the payment rules that protect small suppliers, then shows the real profit after waiting costs.')),
        h('div', { className: 'h3d-note' }, t('Drag the cube to turn it. Rates come from the app\u2019s dated regulatory table.'))),
      h('div', { className: 'h3d-root', ref })));
}
