import { useMemo, useState } from 'react';
import { normalize } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import { Chip, Sheet } from './ui.js';

type Cat = 'team' | 'timing' | 'combat' | 'stats';

interface GlossaryTerm {
  term: string;
  cat: Cat;
  fr: string;
  en: string;
}

const TERMS: GlossaryTerm[] = [
  {
    term: 'ABA',
    cat: 'team',
    fr: 'Équipe où le Lead (A) et le dernier Pokémon (A) partagent des faiblesses similaires, encadrant un pivot (B) chargé d’éliminer leur contre commun.',
    en: 'Lineup where the Lead (A) and Closer (A) share similar weaknesses, cushioned by a middle pivot (B) that handles their shared counter.',
  },
  {
    term: 'ABB',
    cat: 'team',
    fr: 'Un Lead (A) couvrant deux Pokémon arrière (B et B) aux faiblesses proches. Sur un mauvais lead, on envoie un B pour attirer le contre, on le laisse tomber, on farm avec A puis le 2e B finit la partie.',
    en: 'One Lead (A) covering two backline Pokémon (B and B) with shared weaknesses. On a bad lead, swap into one B to draw out the counter, farm down with A, and sweep with the second B.',
  },
  {
    term: 'ABC',
    cat: 'team',
    fr: 'Équipe équilibrée composée de trois Pokémon aux profils et couvertures distincts (souvent un Core duo + un Safe Swap).',
    en: 'Balanced trio of three Pokémon with distinct coverage profiles (typically a Core duo plus a Safe Swap).',
  },
  {
    term: 'Alignement',
    cat: 'combat',
    fr: 'Fait de placer chacun de ses Pokémon face au Pokémon adverse qu’il bat. Garder l’avantage de switch permet de contrôler l’alignement.',
    en: 'Pairing each of your Pokémon against the opponent it beats. Holding switch advantage lets you dictate alignment.',
  },
  {
    term: 'Back-to-back (B2B)',
    cat: 'timing',
    fr: 'Enchaîner deux attaques chargées immédiatement sans attaque immédiate entre les deux — très utile avant un auto-debuff (Éclair Fou, Close Combat, Surpuissance).',
    en: 'Throwing two charged moves consecutively with no fast move in between — key before self-debuffing moves (Wild Charge, Close Combat, Superpower).',
  },
  {
    term: 'Bait (Feinte)',
    cat: 'combat',
    fr: 'Lancer une attaque chargée peu coûteuse (après avoir accumulé l’énergie du nuke) pour forcer l’adversaire à dépenser un bouclier.',
    en: 'Throwing a cheap charged move (ideally after charging to the nuke) to trick the opponent into spending a shield.',
  },
  {
    term: 'BO3 / BO5',
    cat: 'stats',
    fr: 'Best of 3 (premier à 2 victoires) ou Best of 5 (premier à 3 victoires, utilisé en finale). Format standard des tournois régionaux Play! Pokémon.',
    en: 'Best of 3 (first to 2 wins) or Best of 5 (first to 3 wins, used in finals). Standard Play! Pokémon championship format.',
  },
  {
    term: 'Breakpoint / Bulkpoint',
    cat: 'stats',
    fr: 'Seuil d’Attaque qui fait gagner +1 dégât sur chaque attaque immédiate (Breakpoint), ou seuil de Défense qui réduit de 1 les dégâts reçus (Bulkpoint).',
    en: 'Attack threshold that adds +1 damage per fast move (Breakpoint), or Defense threshold that cuts incoming fast-move damage by 1 (Bulkpoint).',
  },
  {
    term: 'Buff / Debuff',
    cat: 'combat',
    fr: 'Modification temporaire d’Attaque ou de Défense (−4 à +4 crans) provoquée par certaines attaques chargées. S’applique même à travers un bouclier et se réinitialise en switchant.',
    en: 'Temporary Attack or Defense stage change (−4 to +4) from charged moves. Applies even through shields and clears when switching out.',
  },
  {
    term: 'Bulk',
    cat: 'stats',
    fr: 'Capacité d’un Pokémon à encaisser des coups (produit Défense × PV). Un bon bulk laisse plus de marge sur les boucliers.',
    en: 'A Pokémon’s durability (Defense × HP product). Higher bulk gives more room to absorb moves without shielding.',
  },
  {
    term: 'Catch (Sac swap)',
    cat: 'combat',
    fr: 'Switcher au moment exact où l’adversaire lance son attaque chargée pour l’encaisser sur un Pokémon qui la résiste ou n’a presque plus de PV.',
    en: 'Switching at the exact turn the opponent throws a charged move to absorb it on a teammate that resists it or is nearly fainted.',
  },
  {
    term: 'Closer',
    cat: 'team',
    fr: 'Pokémon gardé pour la fin de partie, redoutable quand les boucliers sont tombés grâce à de gros nukes ou un fort bulk.',
    en: 'Pokémon played for the endgame, shining once shields are down thanks to hard-hitting nukes or high bulk.',
  },
  {
    term: 'CMP (Charged Move Priority)',
    cat: 'timing',
    fr: 'Priorité quand les deux joueurs lancent une chargée au même tour : l’Attaque effective brute `(base + IV) × CPM` la plus haute passe en premier — sans bonus Obscur ni buffs.',
    en: 'Tie-breaker when both trainers throw charged moves on the same turn: highest raw effective Attack `(base + IV) × CPM` goes first — excluding Shadow bonus and stat stages.',
  },
  {
    term: 'Comptage (Move counts)',
    cat: 'timing',
    fr: 'Compter les attaques immédiates adverses pour savoir quelles chargées il peut lancer (ex. 5-4-5 = 5 coups pour la 1re, 4 pour la 2e grâce au surplus d’énergie).',
    en: 'Counting opponent fast moves to track which charged moves are affordable (e.g. 5-4-5 = 5 for the 1st, 4 for the 2nd using leftover energy).',
  },
  {
    term: 'Core / Corebreaker',
    cat: 'team',
    fr: 'Un Core est un duo de Pokémon qui couvrent mutuellement leurs faiblesses. Un Corebreaker est un Pokémon adverse qui bat l’ensemble du core.',
    en: 'A Core is a duo that covers each other’s weaknesses. A Corebreaker is an opposing Pokémon that defeats the entire core.',
  },
  {
    term: 'DPE / DPT / EPT',
    cat: 'stats',
    fr: 'DPE = Dégâts par Énergie (chargée). DPT = Dégâts par Tour (0,5 s, immédiate). EPT = Énergie par Tour (immédiate).',
    en: 'DPE = Damage Per Energy (charged). DPT = Damage Per Turn (0.5 s, fast). EPT = Energy Per Turn (fast).',
  },
  {
    term: 'Farm / Farm down',
    cat: 'timing',
    fr: 'Achever un adversaire affaibli uniquement avec des attaques immédiates afin de sortir du duel avec un gros stock d’énergie (max 100).',
    en: 'Finishing a low-HP opponent strictly with fast moves to leave the matchup carrying stored energy (up to 100).',
  },
  {
    term: 'Fast move timing (Timing optimal)',
    cat: 'timing',
    fr: 'Lancer sa chargée au dernier tour de l’immédiate adverse (0 tour offert) pour éviter de lui offrir 2 à 4 tours d’énergie gratuits.',
    en: 'Throwing your charged move on the final turn of the opponent’s fast move (0 free turns given) so you don’t gift free energy.',
  },
  {
    term: 'Glass Cannon',
    cat: 'stats',
    fr: 'Pokémon à très forte Attaque mais très fragile (faible bulk) : met une énorme pression sur les boucliers mais tombe vite.',
    en: 'High-Attack, low-bulk Pokémon that puts heavy shield pressure on opponents but faints quickly.',
  },
  {
    term: 'Lead',
    cat: 'team',
    fr: 'Le 1er Pokémon envoyé au début du combat.',
    en: 'The first Pokémon sent out at the start of the battle.',
  },
  {
    term: 'Mirror',
    cat: 'combat',
    fr: 'Duel entre deux Pokémon identiques. Se joue souvent au CMP, aux breakpoints, au comptage et à la gestion des boucliers.',
    en: 'Matchup between two identical species, often decided by CMP, breakpoints, energy timing, and shielding.',
  },
  {
    term: 'Nuke',
    cat: 'combat',
    fr: 'Attaque chargée très puissante et coûteuse en énergie, capable de mettre K.O. ou d’infliger d’énormes dégâts sans bouclier.',
    en: 'Expensive, high-damage charged move meant to heavily chunk or KO unshielded opponents.',
  },
  {
    term: 'Méta 3v3 IA & Surprises 🌶️',
    cat: 'stats',
    fr: 'Classement calculé sur des millions de vrais combats 3v3 joués par notre IA. Le rang ajuste la force des équipiers et des adversaires (un Pokémon peut donc être mieux classé qu’un autre malgré un taux de victoire brut légèrement inférieur). Le badge 🌶️ marque les vraies surprises : Top 75 IA alors que classées au-delà du #60 sur PvPoke (+30 places).',
    en: 'Ranking computed from millions of full 3v3 battles played by our AI. Rank adjusts for teammate and opponent strength (so a Pokémon can rank higher than another with a slightly higher raw winrate). The 🌶️ badge marks genuine sleepers: AI Top 75 despite ranking #61+ on PvPoke (+30 ranks).',
  },
  {
    term: 'Nash (Équilibre de Nash)',
    cat: 'stats',
    fr: 'Répartition de choix (feinte vs nuke en 1v1, ou proportions de trios en Show 6) telle que l’adversaire ne peut pas exploiter tes habitudes, même s’il connaît ta stratégie.',
    en: 'Mix of choices (bait vs nuke in 1v1, or trio frequencies in Show 6) that cannot be exploited even if the opponent knows your exact strategy.',
  },
  {
    term: 'Note de combat (échelle 500)',
    cat: 'stats',
    fr: 'Score d’un duel entre 0 et 1 000 basé sur les PV restants : 500 = égalité parfaite, > 500 = victoire (600+ = victoire nette), < 500 = défaite.',
    en: 'Battle rating from 0 to 1,000 based on remaining HP: 500 = exact tie, > 500 = win (600+ = dominant win), < 500 = loss.',
  },
  {
    term: 'Overfarm',
    cat: 'timing',
    fr: 'Accumuler volontairement plus d’énergie que nécessaire avant de lancer sa chargée (pour menacer un nuke, préparer le Pokémon suivant ou gérer un timing optimal).',
    en: 'Building extra energy past a charged move’s cost before throwing (to threaten a nuke, carry energy, or hit optimal timing).',
  },
  {
    term: 'Overtap',
    cat: 'timing',
    fr: 'Placer une attaque immédiate de trop par erreur, ce qui retarde le lancement d’une attaque chargée (parfois fatal avant un K.O.).',
    en: 'Accidentally queuing an extra fast move that delays your charged move (sometimes losing the race to a KO).',
  },
  {
    term: 'RPS (Pierre-Feuille-Ciseaux)',
    cat: 'combat',
    fr: 'Situation très polarisée où l’issue du combat dépend surtout de l’alignement initial du lead et des contres durs.',
    en: 'Rock-Paper-Scissors: highly polarized matches where outcomes hinge heavily on lead alignment and hard counters.',
  },
  {
    term: 'Safe Swap (Pivot)',
    cat: 'team',
    fr: 'Pokémon flexible envoyé sur un mauvais lead : subit peu de défaites écrasantes et peut reprendre le switch ou un bouclier grâce à 1–2 immédiates d’avance.',
    en: 'Flexible swap sent into a bad lead: avoids crushing losses and can flip switch or grab a shield with a 1–2 fast-move energy lead.',
  },
  {
    term: 'Show 6, Pick 3',
    cat: 'stats',
    fr: 'Format officiel des tournois régionaux Play! Pokémon : chaque joueur présente 6 Pokémon verrouillés (sans doublon d’espèce) et en choisit 3 avant chaque manche.',
    en: 'Official Play! Pokémon championship format: each trainer reveals a locked roster of 6 unique species and picks 3 before each game.',
  },
  {
    term: 'Species Clause',
    cat: 'stats',
    fr: 'Règle de tournoi interdisant deux Pokémon du même numéro de Pokédex dans un roster de 6 (ex. pas de version normale + Obscur du même Pokémon).',
    en: 'Tournament rule forbidding two Pokémon sharing the same Pokédex number in a 6-Pokémon roster (e.g. no normal + Shadow pair).',
  },
  {
    term: 'STAB',
    cat: 'stats',
    fr: 'Bonus de ×1,2 sur les dégâts quand le type de l’attaque correspond à l’un des types du lanceur.',
    en: 'Same-Type Attack Bonus: ×1.2 damage multiplier when a move matches one of the attacker’s types.',
  },
  {
    term: 'Stat Product',
    cat: 'stats',
    fr: 'Produit Attaque × Défense × PV à la limite de PC. C’est la base du classement des IVs (Rang 1 = plus haut Stat Product), mais il ne prend pas en compte le CMP ni les breakpoints.',
    en: 'Attack × Defense × HP product under the CP cap. Basis for IV rankings (Rank 1 = highest Stat Product), though it ignores CMP and breakpoints.',
  },
  {
    term: 'Threat Score & Poids méta',
    cat: 'stats',
    fr: 'Indice mesurant la vulnérabilité d’une équipe face au méta (plus bas = mieux couvert). Attention : un classement pondéré peut gonfler un pick qui bat 1–2 Pokémon très « lourds » — compare toujours avec le mode Égalitaire (sans poids) et l’Usage réel.',
    en: 'Metric estimating how vulnerable a team is to the meta (lower = better covered). Weighted rankings can inflate niche picks that beat high-weight targets — compare against Equal (unweighted) and Real Usage modes.',
  },
  {
    term: 'Undercharge',
    cat: 'timing',
    fr: 'Réduire volontairement la charge du mini-jeu d’une attaque chargée pour laisser quelques PV à l’adversaire et le farmer ensuite à l’immédiate.',
    en: 'Intentionally skipping bubbles on a charged-move minigame to leave the opponent with low HP so you can farm them down for extra energy.',
  },
];

export function PvpGlossaryButton({ className = '' }: { className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-card/85 px-2.5 text-xs font-bold text-ink transition hover:bg-paper-2 active:scale-95 ${className}`}
        aria-label={t.pvp_glossary_title}
        title={t.pvp_glossary_title}
      >
        <span aria-hidden="true">📖</span>
        <span className="hidden sm:inline">{t.pvp_glossary_btn}</span>
      </button>
      <PvpGlossarySheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function PvpGlossarySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'all' | Cat>('all');

  const items = useMemo(() => {
    const nq = normalize(q);
    return TERMS.filter((x) => {
      if (cat !== 'all' && x.cat !== cat) return false;
      if (!nq) return true;
      return normalize(`${x.term} ${x.fr} ${x.en}`).includes(nq);
    });
  }, [q, cat]);

  return (
    <Sheet open={open} onClose={onClose} title={`📖 ${t.pvp_glossary_title}`}>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t.pvp_glossary_search}
        aria-label={t.pvp_glossary_search}
        className="mb-2 min-h-10 w-full rounded-xl border border-field bg-card px-3 text-[16px] placeholder:text-ink-3"
      />
      <div className="mb-3 flex flex-wrap gap-1">
        {(['all', 'team', 'timing', 'combat', 'stats'] as const).map((c) => (
          <Chip key={c} active={cat === c} onClick={() => setCat(c)} className="min-h-7 px-2.5 text-xs">
            {c === 'all' ? t.filter_all : t.pvp_glossary_cat[c]}
          </Chip>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">{t.nothing_here}</p>
      ) : (
        <dl className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {items.map((x) => (
            <div key={x.term} className="rounded-xl bg-paper-2/60 p-2.5">
              <dt className="flex items-center justify-between gap-2 text-sm font-extrabold text-ink">
                <span>{x.term}</span>
                <span className="rounded bg-card px-1.5 py-px text-[10px] font-semibold text-ink-3 ring-1 ring-line">
                  {t.pvp_glossary_cat[x.cat]}
                </span>
              </dt>
              <dd className="mt-1 text-xs leading-relaxed text-ink-2">{lang === 'fr' ? x.fr : x.en}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-3 border-t border-line pt-2 text-[11px] text-ink-3">
        {t.pvp_glossary_source}{' '}
        <a
          href="https://www.margxt.fr/le-lexique-du-pvp-dans-pokemon-go/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-sky hover:underline"
        >
          Margxt
        </a>
      </p>
    </Sheet>
  );
}
