import { expect, test } from '@playwright/test';
import { adminLogin, apiCreateList, apiRegister } from '../fixtures.js';

test('a collection keeps a history of what happened in it and lets the owner undo operations', async ({ page }) => {
  await apiRegister(page.request);
  const list = { id: await apiCreateList(page.request, 'Histoire', ['1', '4']) };
  await page.request.put(`/api/lists/${list.id}/entries`, { data: { entries: [{ variantKey: '1', shiny: false, done: true }] } });
  await page.goto(`/lists/${list.id}`);
  await page.getByRole('button', { name: 'Historique' }).click();
  const sheet = page.locator('dialog[open]');
  await expect(sheet.getByText(/^Tu as coché \d+ Pokémon comme attrapés?$/)).toBeVisible();
  await expect(sheet.getByText(/^Tu as ajouté \d+ Pokémon$/)).toBeVisible();
  await expect(sheet.getByText('Tu as créé la collection')).toBeVisible();

  // Undo the "caught" operation directly from the history sheet.
  await sheet.getByRole('button', { name: 'Annuler', exact: true }).first().click();
  await expect(sheet.getByText('Annulé', { exact: true }).first()).toBeVisible();
  const after = (await (await page.request.get(`/api/lists/${list.id}`)).json()).list;
  expect(after.doneCount).toBe(0);
});

test('several cards at once: tick, send to the basket, remove', async ({ page }) => {
  await apiRegister(page.request);
  const list = { id: await apiCreateList(page.request, 'Plusieurs', ['1', '4', '7']) };
  await page.goto(`/lists/${list.id}`);
  await page.getByRole('button', { name: 'Sélectionner' }).click();
  await page.getByRole('button', { name: 'Bulbizarre', exact: true }).click();
  await page.getByRole('button', { name: 'Salamèche', exact: true }).click();
  const bar = page.getByRole('toolbar');
  // A card picks both its genders; a filter narrows the selection to one of them.
  await expect(bar.getByText('4 sélectionnés')).toBeVisible();
  await bar.getByRole('button', { name: '♀ Femelle' }).click();
  await expect(bar.getByText('2 sélectionnés')).toBeVisible();
  await bar.getByRole('button', { name: 'Attrapés' }).click();
  await expect(bar).toHaveCount(0);
  const after = (await (await page.request.get(`/api/lists/${list.id}`)).json()).list;
  expect(after.entries.filter((e: { done: boolean }) => e.done).map((e: { variantKey: string; gender: string }) => `${e.variantKey}${e.gender}`).sort()).toEqual(['1f', '4f']);

  await page.getByRole('button', { name: 'Sélectionner' }).click();
  await page.getByRole('button', { name: 'Tout', exact: true }).click();
  await page.getByRole('toolbar').getByRole('button', { name: '♂ Mâle' }).click();
  await page.getByRole('toolbar').getByRole('button', { name: 'Retirer' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect.poll(async () => (await (await page.request.get(`/api/lists/${list.id}`)).json()).list.entries.length).toBe(3);
});

test('a game search pasted into a collection adds what it shows', async ({ page }) => {
  await apiRegister(page.request);
  const list = { id: await apiCreateList(page.request, 'Import', ['1']) };
  await page.goto(`/lists/${list.id}`);
  await page.getByRole('button', { name: 'Ajouter des Pokémon' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('tab', { name: 'Importer' }).click();
  await sheet.getByLabel('Recherche du jeu').fill('1-3&!costume&!shiny&cp10-500');
  await expect(sheet.getByText(/^Ignoré .*cp10-500/)).toBeVisible();
  await expect(sheet.getByText(/déjà dans la collection/)).toBeVisible();
  await sheet.getByRole('button', { name: /^Ajouter \d+ Pokémon$/ }).click();
  await expect(page.getByText(/Pokémon ajoutés/)).toBeVisible();
  const keys = new Set((await (await page.request.get(`/api/lists/${list.id}`)).json()).list.entries.map((e: { variantKey: string }) => e.variantKey));
  expect([...keys].sort()).toEqual(expect.arrayContaining(['1', '2', '3']));
});

test('shinies are in the game string by default, and can be left out', async ({ page }) => {
  await apiRegister(page.request);
  const list = (await (await page.request.post('/api/lists', { data: { name: 'Shinies' } })).json()).list;
  await page.request.put(`/api/lists/${list.id}/entries`, { data: { entries: [{ variantKey: '1', gender: 'm', shiny: true }, { variantKey: '4', gender: 'm', shiny: false }] } });
  await page.goto(`/lists/${list.id}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'Français' }).click();
  // Only traded and lucky are left out by default: the shiny Bulbasaur is searched for.
  await expect(sheet.getByRole('button', { name: 'Chromatiques', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect((await sheet.locator('code').allTextContents()).join('\n')).toMatch(/(^|[&,])chromatique/);
  await sheet.getByRole('button', { name: 'Chromatiques', exact: true }).click();
  await expect(sheet.locator('code').first()).toContainText('!chromatique&');
  await expect(sheet.getByText(/Décoche « Chromatiques »/)).toBeVisible();
});

test('a collection sorts by Pokédex order, recently added or name, and remembers it', async ({ page }) => {
  await apiRegister(page.request);
  const id = await apiCreateList(page.request, 'Tri', ['25:m']);
  await page.request.put(`/api/lists/${id}/entries`, { data: { entries: [{ variantKey: '4', gender: 'm', shiny: false }] } });
  await page.request.put(`/api/lists/${id}/entries`, { data: { entries: [{ variantKey: '1', gender: 'm', shiny: false }] } });
  await page.goto(`/lists/${id}`);
  const names = () => page.locator('main ul > li button[aria-pressed]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? '').filter((l) => !/^[♂♀]/.test(l)));
  const sort = page.getByRole('combobox', { name: 'Trier' });
  await sort.selectOption({ label: 'Ordre d’ajout' });
  expect(await names()).toEqual(['Pikachu', 'Salamèche', 'Bulbizarre']);
  await sort.selectOption({ label: 'Ajoutés récemment' });
  expect(await names()).toEqual(['Bulbizarre', 'Salamèche', 'Pikachu']);
  await sort.selectOption({ label: 'Ordre du Pokédex' });
  expect(await names()).toEqual(['Bulbizarre', 'Salamèche', 'Pikachu']);
  await sort.selectOption({ label: 'Nom (A → Z)' });
  expect(await names()).toEqual(['Bulbizarre', 'Pikachu', 'Salamèche']);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Trier' })).toHaveValue('name');
});

test('collections can be put in any order', async ({ page }) => {
  await apiRegister(page.request);
  await apiCreateList(page.request, 'Première', ['1']);
  await apiCreateList(page.request, 'Deuxième', ['4']);
  await page.goto('/lists');
  await expect(page.locator('main li').first()).toContainText('Deuxième'); // the newest on top
  await page.getByRole('button', { name: 'Réorganiser' }).click();
  await page.getByRole('button', { name: 'Descendre' }).first().click();
  await expect(page.locator('main li').first()).toContainText('Première');
  await page.reload();
  await expect(page.locator('main li').first()).toContainText('Première');
  // Dragged by the handle: the second one goes back on top.
  await page.getByRole('button', { name: 'Réorganiser' }).click();
  const handle = page.getByRole('button', { name: /^Déplacer Deuxième/ });
  const target = page.getByRole('button', { name: /^Déplacer Première/ });
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + ((to.y - from.y) * i) / 10 - 10);
  await page.mouse.up();
  await expect(page.locator('main li').first()).toContainText('Deuxième');
  await page.reload();
  await expect(page.locator('main li').first()).toContainText('Deuxième');
});

test('the game string can show pre-evolutions too, keeping gender and luck', async ({ page }) => {
  await apiRegister(page.request);
  const list = (await (await page.request.post('/api/lists', { data: { name: 'Chanceux' } })).json()).list;
  await page.request.put(`/api/lists/${list.id}/entries`, { data: { entries: [{ variantKey: '3', gender: 'f', shiny: false, tag: 'lucky' }] } });
  await page.goto(`/lists/${list.id}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'Français' }).click();
  // The lucky exclusion would hide what is wanted: off for this check.
  await sheet.getByRole('button', { name: 'Déjà chanceux' }).click();
  const code = sheet.locator('code').first();
  await expect(code).not.toContainText('1-3');
  await sheet.getByRole('button', { name: 'Avec les pré-évolutions' }).click();
  await expect(code).toHaveText(/(^|[&,])1-3([&,]|$)|1,2,3/);
  await expect(code).toContainText('femelle');
  await expect(code).toContainText('chanceux');
  // Remembered on this device.
  await page.reload();
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Avec les pré-évolutions' })).toHaveAttribute('aria-pressed', 'true');
});

test('a long game search can be cut into strings under a chosen length', async ({ page }) => {
  await apiRegister(page.request);
  const ds = await (await page.request.get('/api/data/pokedex.json')).json();
  const both = (ds.variants as { key: string; kind: string; genders?: string[] }[]).filter((v) => v.kind === 'base' && v.genders?.length === 2).slice(0, 300);
  const id = await apiCreateList(page.request, 'Longue', both.map((v, i) => `${v.key}:${i % 2 ? 'm' : 'f'}`));
  await page.goto(`/lists/${id}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByRole('button', { name: 'Aucune', exact: true }).click();
  await expect(sheet.locator('code')).toHaveCount(1);
  expect((await sheet.locator('code').first().textContent())!.length).toBeGreaterThan(500);
  await sheet.getByRole('button', { name: '500', exact: true }).click();
  await expect.poll(() => sheet.locator('code').count()).toBeGreaterThan(1);
  for (const text of await sheet.locator('code').allTextContents()) expect(text.length).toBeLessThanOrEqual(500);
});

test('the last Pokémon of a collection brings confetti; sounds can be switched off in Me', async ({ page }) => {
  await apiRegister(page.request);
  const id = await apiCreateList(page.request, 'Presque', ['81', '25:m']);
  await page.request.put(`/api/lists/${id}/entries`, { data: { entries: [{ variantKey: '81', gender: '', shiny: false, done: true }] } });
  await page.goto(`/lists/${id}`);
  await page.getByRole('button', { name: 'Pikachu', exact: true }).click();
  await expect(page.locator('body > canvas[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByText('2 / 2 attrapés')).toBeVisible();
  await expect(page.locator('body > canvas[aria-hidden="true"]')).toHaveCount(0, { timeout: 5000 }); // gone after the burst

  await page.goto('/me?tab=prefs');
  const sounds = page.getByRole('button', { name: /^Sons/ });
  await expect(sounds).toHaveAttribute('aria-pressed', 'true');
  await sounds.click();
  await expect(sounds).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('fx-sounds'))).toBe('0');
});

test('a collection can be searched by name, number or costume', async ({ page }) => {
  await apiRegister(page.request);
  const ds = await (await page.request.get('/api/data/pokedex.json')).json();
  const costume = (ds.variants as { key: string; kind: string; dex: number; label?: { fr?: string } }[]).find((v) => v.kind === 'costume' && v.dex === 25 && v.label?.fr)!;
  const id = await apiCreateList(page.request, 'Cherche', ['1', '4', '7', '10', '13', '16', '19', '23', '81', `${costume.key}:m`]);
  await page.goto(`/lists/${id}`);
  const search = page.getByRole('searchbox', { name: 'Chercher dans la collection' });
  const cards = page.locator('main ul > li');
  await expect(cards).toHaveCount(10);
  await search.fill('salameche');
  await expect(cards).toHaveCount(1);
  await search.fill('81');
  await expect(cards).toHaveCount(1);
  await search.fill(costume.label!.fr!.split(' ')[0]!);
  await expect(cards.first()).toBeVisible();
  await search.fill('mewtwo');
  await expect(page.getByText('Aucun Pokémon ne correspond à « mewtwo » ici.')).toBeVisible();
});

test('game search warns when forms, colours or costumes cannot be filtered, and lists the Pokémon concerned', async ({ page }) => {
  await apiRegister(page.request);
  const ds = await (await page.request.get('/api/data/pokedex.json')).json();
  const costume = (ds.variants as { key: string; kind: string; dex: number; label?: { fr?: string } }[]).find((v) => v.kind === 'costume' && v.dex === 25 && v.label?.fr)!;

  // A plain list gets no warning.
  const plainId = await apiCreateList(page.request, 'Simples', ['1', '4']);
  await page.goto(`/lists/${plainId}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  await expect(page.locator('dialog[open]').getByRole('note')).toHaveCount(0);

  // Forms (Squawkabilly, Minior), Paldean Tauros breeds and multi-costume Pikachu trigger the warning and are listed.
  const mixedId = await apiCreateList(page.request, 'Couleurs', ['1', '931.fBLUE:m', '774.fRED', '128.fPALDEA_AQUA', `${costume.key}:m`]);
  await page.goto(`/lists/${mixedId}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  const sheet = page.locator('dialog[open]');
  const note = sheet.getByRole('note');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Attention : formes ou costumes non distingués');
  await expect(note).toContainText('Tapatoès');
  await expect(note).toContainText('Plumage Bleu');
  await expect(note).toContainText('Météno');
  await expect(note).toContainText('Rouge');
  await expect(note).toContainText('Tauros');
  await expect(note).toContainText('Race Aquatique');
  await expect(note).toContainText('Pikachu');
  await expect(note).not.toContainText('Bulbizarre');

  // Leaving costumes out of the search removes Pikachu from the warning too.
  await sheet.getByRole('button', { name: 'Costumés', exact: true }).click();
  await expect(note).not.toContainText('Pikachu');
  await expect(note).toContainText('Tapatoès');
  await page.keyboard.press('Escape');

  // The same warning appears in the Share sheet when including the in-game search.
  await page.getByRole('button', { name: 'Partager' }).click();
  const shareNote = page.locator('dialog[open]').getByRole('note');
  await expect(shareNote).toBeVisible();
  await expect(shareNote).toContainText('Tapatoès');
  await page.keyboard.press('Escape');

  // More than 8 affected variants collapse behind a "see N more" toggle.
  const vivs = (ds.variants as { key: string; kind: string; dex: number }[]).filter((v) => v.dex === 666 && v.kind === 'form' && !v.key.endsWith('.g2')).slice(0, 10);
  const manyId = await apiCreateList(page.request, 'Prismillons', vivs.map((v) => `${v.key}:m`));
  await page.goto(`/lists/${manyId}`);
  await page.getByRole('button', { name: 'Copier pour le jeu' }).click();
  const manyNote = page.locator('dialog[open]').getByRole('note');
  await expect(manyNote.locator('li')).toHaveCount(8);
  await manyNote.getByRole('button', { name: 'voir les 2 autres' }).click();
  await expect(manyNote.locator('li')).toHaveCount(10);
  await manyNote.getByRole('button', { name: 'voir moins' }).click();
  await expect(manyNote.locator('li')).toHaveCount(8);
});

test('collection UX: starter template, contextual /dex?to add, entry notes, filters, long-press and duplicate', async ({ page }) => {
  await apiRegister(page.request);

  // 1. Starter template when creating a new collection.
  await page.goto('/lists');
  await page.getByRole('button', { name: 'Nouvelle collection' }).first().click();
  const createSheet = page.locator('dialog[open]');
  await createSheet.getByRole('button', { name: 'Gen 1 · Kanto', exact: true }).click();
  await expect(createSheet.getByLabel('Nom')).toHaveValue('Gen 1 · Kanto');
  await createSheet.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByText(/Pokémon ajoutés/)).toBeVisible();
  await expect(page.getByText('Gen 1 · Kanto')).toBeVisible();

  // 2. Mixed collection to test notes, shiny/tag filters, long-press pick, contextual add, and duplicate.
  const list = (await (await page.request.post('/api/lists', { data: { name: 'Ma Liste UX' } })).json()).list;
  await page.request.put(`/api/lists/${list.id}/entries`, {
    data: {
      entries: [
        { variantKey: '1', gender: 'm', shiny: false, tag: 'lucky', done: false },
        { variantKey: '4', gender: 'm', shiny: true, tag: '', done: false },
      ],
    },
  });

  await page.goto(`/lists/${list.id}`);
  // Personal note via the card options menu.
  const bulbaCard = page.locator('li', { hasText: 'Bulbizarre' });
  await bulbaCard.getByRole('button', { name: 'Options' }).click();
  const optSheet = page.locator('dialog[open]');
  await optSheet.getByLabel('Note personnelle').fill('Réservé à Tom');
  await optSheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Note enregistrée')).toBeVisible();
  await expect(bulbaCard.getByText('Réservé à Tom')).toBeVisible();

  // Quick Shiny & Tag filters inside the collection.
  await page.getByRole('button', { name: 'Shiny', exact: true }).click();
  await expect(page.locator('main ul > li')).toHaveCount(1);
  await expect(page.getByText('Salamèche')).toBeVisible();
  await page.getByRole('button', { name: 'Shiny', exact: true }).click();
  await page.getByRole('button', { name: 'Chanceux', exact: true }).click();
  await expect(page.locator('main ul > li')).toHaveCount(1);
  await expect(page.getByText('Bulbizarre')).toBeVisible();
  await page.getByRole('button', { name: 'Chanceux', exact: true }).click();

  // Long-press (contextmenu) selects all genders of the pressed card (not 0).
  await bulbaCard.getByRole('button', { name: 'Bulbizarre' }).click({ button: 'right' });
  const bar = page.getByRole('toolbar');
  await expect(bar.getByText('1 sélectionné')).toBeVisible();
  await bar.getByRole('button', { name: 'Terminé' }).click();

  // In-collection Quick Add drawer: search, switch initial status to "Déjà attrapé", add in 1 tap without leaving the collection.
  await page.getByRole('button', { name: 'Ajouter des Pokémon' }).click();
  const quickSheet = page.locator('dialog[open]');
  await expect(quickSheet.getByText('Ajouter dans « Ma Liste UX »')).toBeVisible();
  const presetsToggle = quickSheet.getByRole('button', { name: /Réglages/ });
  if (await presetsToggle.isVisible()) await presetsToggle.click();
  await quickSheet.getByRole('button', { name: 'Déjà attrapé', exact: true }).click();
  await quickSheet.getByPlaceholder('Nom ou numéro').fill('pikachu');
  await quickSheet.getByRole('button', { name: 'Ajouter Pikachu', exact: true }).click();
  await expect(quickSheet.getByText('+2 ajoutés')).toBeVisible();
  const afterQuick = (await (await page.request.get(`/api/lists/${list.id}`)).json()).list;
  expect(afterQuick.entries.filter((e: { variantKey: string; done: boolean }) => e.variantKey === '25' && e.done)).toHaveLength(2);
  // Reset status back to "À chasser" before opening the full Pokédex.
  await quickSheet.getByRole('button', { name: 'À chasser', exact: true }).click();

  // Escape hatch to the full Pokédex keeps the collection pre-selected and shows "Déjà dedans" badges.
  await quickSheet.getByRole('link', { name: 'Pokédex complet' }).click();
  await expect(page).toHaveURL(new RegExp(`/dex\\?to=${list.id}$`));
  await expect(page.getByText('Ajout dans « Ma Liste UX »')).toBeVisible();
  await page.getByPlaceholder('Nom ou numéro').fill('carapuce');
  await page.getByRole('button', { name: 'Ajouter Carapuce', exact: true }).click();
  const addSheet = page.locator('dialog[open]');
  await expect(addSheet.getByLabel(/Ma Liste UX/)).toBeChecked();
  await addSheet.getByRole('button', { name: /^Ajouter · / }).click();
  await expect(page.getByText(/Ajouté à 1 collection/)).toBeVisible();

  // Re-opening Carapuce now shows the "Déjà dedans" badge on Ma Liste UX.
  await page.getByRole('button', { name: 'Ajouter Carapuce', exact: true }).click();
  await expect(page.locator('dialog[open] li', { hasText: 'Ma Liste UX' }).getByText('Déjà dedans')).toBeVisible();
  await page.keyboard.press('Escape');

  // 1-tap mode directly on the Pokédex adds immediately without opening a sheet.
  await page.getByRole('button', { name: 'Ajout 1 clic', exact: true }).click();
  await page.getByPlaceholder('Nom ou numéro').fill('rondoudou');
  await page.getByRole('button', { name: 'Ajouter Rondoudou', exact: true }).click();
  await expect(page.getByText('Rondoudou ajouté')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ajout 1 clic', exact: true }).click();

  // Back to collection -> duplicate own list from Edit sheet.
  await page.getByRole('link', { name: 'Retour', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/${list.id}$`));
  await page.getByRole('button', { name: 'Modifier' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Dupliquer cette collection' }).click();
  await expect(page.getByText('Collection dupliquée')).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(`/lists/${list.id}$`));
});

test('a Lucky Mew waits outside the progress, with its hourglass explained', async ({ page }) => {
  await apiRegister(page.request);
  const id = await apiCreateList(page.request, 'Chanceux', ['1']);
  await page.request.put(`/api/lists/${id}/entries`, { data: { entries: [{ variantKey: '151', shiny: false, tag: 'lucky' }, { variantKey: '251', shiny: false, tag: 'hundo+lucky' }, { variantKey: '25', shiny: false, tag: 'lucky' }] } });
  const lists = await (await page.request.get('/api/lists')).json();
  expect((lists.lists ?? lists).find((l: { id: string }) => l.id === id).waitingCount).toBe(2);
  await page.goto(`/lists/${id}`);
  await expect(page.getByText(/2 Pokémon ont un sablier/)).toBeVisible();
  await expect(page.getByText(/⏳ 2 en attente/)).toBeVisible();
  // An hourglass cannot be caught: a tap says why and leaves it to catch.
  await page.getByRole('button', { name: 'Mew', exact: true }).click();
  await expect(page.getByText(/pas encore possible dans le jeu/).last()).toBeVisible();
  expect((await (await page.request.get(`/api/lists/${id}`)).json()).list.entries.find((e: { variantKey: string }) => e.variantKey === '151').done).toBe(false);
  // Select all leaves the hourglasses out.
  await page.getByRole('button', { name: 'Sélectionner' }).click();
  await page.getByRole('button', { name: 'Tout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mew', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Bulbizarre', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a collection made from a template takes new releases, never what the player removed', async ({ page }) => {
  await apiRegister(page.request);
  const created = await page.request.post('/api/lists', { data: { name: 'Méga', template: { id: 'mega', tag: '' } } });
  const id = (await created.json()).list.id as string;
  expect((await (await page.request.get(`/api/lists/${id}`)).json()).list.autoTemplate).toEqual({ id: 'mega', tag: '' });
  const sync = async (keys: string[]) => (await (await page.request.post(`/api/lists/${id}/template/sync`, { data: { keys } })).json()).fresh as string[];
  expect(await sync(['3.fMEGA', '6.fMEGA_X'])).toEqual(['3.fMEGA', '6.fMEGA_X']);
  // A new Mega comes out: only it is new; one removed by the player is not brought back.
  expect(await sync(['3.fMEGA', '6.fMEGA_X', '9.fMEGA'])).toEqual(['9.fMEGA']);
  expect(await sync(['3.fMEGA', '6.fMEGA_X', '9.fMEGA'])).toEqual([]);
  // Switched off: nothing comes in any more.
  await page.request.patch(`/api/lists/${id}`, { data: { template: null } });
  expect(await sync(['3.fMEGA', '15.fMEGA'])).toEqual([]);
});

test('an existing collection can start following a template: only later releases come in', async ({ page }) => {
  await apiRegister(page.request);
  const id = await apiCreateList(page.request, 'Mes costumes', ['1']);
  await page.request.patch(`/api/lists/${id}`, { data: { template: { id: 'costumes', tag: '' } } });
  const sync = async (keys: string[], baseline = false) => (await (await page.request.post(`/api/lists/${id}/template/sync`, { data: { keys, baseline } })).json()).fresh as string[];
  // Today's costumes count as seen, none is added; a new one later is.
  expect(await sync(['25.cHAT', '7.cSUNGLASSES'], true)).toEqual([]);
  expect(await sync(['25.cHAT', '7.cSUNGLASSES', '1.cPARTY'])).toEqual(['1.cPARTY']);
});

test("a manager says what the game lets a species be, when the game master lags behind", async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.8.4.1' } });
  const page = await ctx.newPage();
  await adminLogin(page.request);
  const speciesOf = async (dex: number) => ((await (await page.request.get('/api/data/pokedex.json')).json()).species as { dex: number; dynamax?: boolean; tradable?: boolean }[]).find((s) => s.dex === dex)!;
  // Mew can never be traded in the game master; a manager says it now can (and can Dynamax), then back to automatic.
  expect((await page.request.put('/api/overrides/151/abilities', { data: { lucky: true, shadow: null, dynamax: true } })).ok()).toBe(true);
  const mew = await speciesOf(151);
  expect(mew.tradable).toBeUndefined();
  expect(mew.dynamax).toBe(true);
  await page.request.put('/api/overrides/151/abilities', { data: { lucky: null, shadow: null, dynamax: null } });
  expect((await speciesOf(151)).tradable).toBe(false);
  await ctx.close();
});
