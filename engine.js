const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function loadMasqueradeData(url = './masquerade_data.json') {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không tải được dữ liệu (${res.status}): ${url}`);
  }
  return res.json();
}

export function isCharacterInPool(char, {
  sets = ['dracula', 'mummy'],
  tiers = ['base', 'advance', 'promo'],
  includePromoDracula = true
} = {}) {
  const tags = char.tags || [];
  const matchNormalSetTier = sets.includes(char.set) && tiers.includes(char.tier);

  const matchPromoDracula =
    includePromoDracula &&
    sets.includes('dracula') &&
    tiers.includes('promo') &&
    tags.includes('promo_dracula');

  return matchNormalSetTier || matchPromoDracula;
}

export function buildPoolConfig(data, {
  sets = ['dracula', 'mummy'],
  tiers = ['base', 'advance', 'promo'],
  includePromoDracula = true,
  pickedIds = [],
  bannedIds = []
} = {}) {
  const byId = new Map(data.characters.map((c) => [c.id, c]));
  const bannedSet = new Set(bannedIds.filter((id) => byId.has(id)));

  const poolSet = new Set(
    data.characters
      .filter((c) => isCharacterInPool(c, { sets, tiers, includePromoDracula }))
      .map((c) => c.id)
  );

  for (const id of bannedSet) {
    poolSet.delete(id);
  }

  const lockedIds = [];
  const conflicts = [];

  for (const id of pickedIds) {
    if (!byId.has(id)) continue;
    if (bannedSet.has(id)) {
      conflicts.push(id);
      continue;
    }
    poolSet.add(id);
    lockedIds.push(id);
  }

  return {
    allowedPoolIds: [...poolSet],
    lockedIds,
    effectiveBannedIds: [...bannedSet],
    conflicts
  };
}

export function inspectSelectionWarnings(data, { allowedPoolIds, lockedIds = [], playerCount }) {
  const byId = new Map(data.characters.map((c) => [c.id, c]));
  const allowedSet = new Set(allowedPoolIds);
  const lockedSet = new Set(lockedIds);
  const warnings = [];

  if (lockedIds.length > playerCount) {
    warnings.push(`Đang Pick ${lockedIds.length} lá nhưng số người chơi chỉ là ${playerCount}.`);
  }

  for (const rel of data.relations || []) {
    if (rel.rule_type !== 'REQUIRES' || !lockedSet.has(rel.source_id)) continue;

    if (rel.requires_any && rel.requires_any.length > 0) {
      const hasOptionInPool = rel.requires_any.some((id) => allowedSet.has(id));
      if (!hasOptionInPool) {
        const names = rel.requires_any.map((id) => byId.get(id)?.name || id).join(' / ');
        warnings.push(`${byId.get(rel.source_id)?.name || rel.source_id} cần ${names}, nhưng đang bị loại khỏi pool.`);
      }
    } else if (rel.target_id && !allowedSet.has(rel.target_id)) {
      warnings.push(`${byId.get(rel.source_id)?.name || rel.source_id} cần ${byId.get(rel.target_id)?.name || rel.target_id}, nhưng đang bị loại khỏi pool.`);
    }
  }

  const needsThreeMasked = lockedSet.has('notm_cat') || lockedSet.has('notm_mirror');
  if (needsThreeMasked) {
    const maskedInPool = allowedPoolIds.filter((id) => byId.get(id)?.tags?.includes('masked')).length;
    if (maskedInPool < 3) {
      warnings.push(`Pool hiện tại chỉ có ${maskedInPool} lá masked, không đủ ngưỡng >= 3 cho Pick đã chọn.`);
    }
  }

  return warnings;
}

export function validateDeck(deck, data) {
  const errors = [];
  const ids = new Set(deck.map((c) => c.id));
  let mummyBossCount = 0;
  let maskedCount = 0;

  for (const char of deck) {
    const tags = char.tags || [];
    if (tags.includes('mummy_boss')) mummyBossCount++;
    if (tags.includes('masked')) maskedCount++;
  }

  if (mummyBossCount > 1) {
    errors.push('Có hơn 1 The Mummy (tối đa 1).');
  }

  for (const rel of data.relations || []) {
    if (rel.rule_type !== 'REQUIRES' || !ids.has(rel.source_id)) continue;

    if (rel.requires_any && rel.requires_any.length > 0) {
      const ok = rel.requires_any.some((id) => ids.has(id));
      if (!ok) {
        errors.push(`${rel.source_id} cần 1 trong [${rel.requires_any.join(', ')}].`);
      }
    } else if (rel.target_id && !ids.has(rel.target_id)) {
      errors.push(`${rel.source_id} cần ${rel.target_id}.`);
    }
  }

  const needsThreeMasked = ids.has('notm_cat') || ids.has('notm_mirror');
  if (needsThreeMasked && maskedCount < 3) {
    errors.push(`Cần >= 3 khách giấu mặt (hiện có ${maskedCount}).`);
  } else if (maskedCount === 1) {
    errors.push('Có 1 khách giấu mặt thì cần thêm ít nhất 1 khách giấu mặt khác.');
  }

  return { valid: errors.length === 0, errors };
}

export function buildDeck(
  data,
  { playerCount, allowedPoolIds, lockedIds = [], maxTries = 400 }
) {
  const byId = new Map(data.characters.map((c) => [c.id, c]));
  const allowedSet = new Set(allowedPoolIds);
  const pool = [...allowedSet].map((id) => byId.get(id)).filter(Boolean);

  if (playerCount <= 0) {
    return { success: false, deck: [], error: 'Số người chơi phải lớn hơn 0.' };
  }

  for (let attempt = 0; attempt < maxTries; attempt++) {
    const deck = [];
    const usedIds = new Set();
    let hasMummyBoss = false;

    const canAdd = (char) => {
      if (!char) return false;
      if (!allowedSet.has(char.id)) return false;
      if (usedIds.has(char.id)) return false;
      if (char.tags?.includes('mummy_boss') && hasMummyBoss) return false;
      return true;
    };

    const addChar = (char) => {
      if (!canAdd(char)) return false;
      deck.push(char);
      usedIds.add(char.id);
      if (char.tags?.includes('mummy_boss')) hasMummyBoss = true;
      return true;
    };

    for (const id of lockedIds) {
      if (!allowedSet.has(id)) continue;
      addChar(byId.get(id));
    }

    const resolveRequires = () => {
      let changed = true;
      while (changed) {
        changed = false;
        for (const rel of data.relations || []) {
          if (rel.rule_type !== 'REQUIRES' || !usedIds.has(rel.source_id)) continue;

          if (rel.requires_any && rel.requires_any.length > 0) {
            if (!rel.requires_any.some((id) => usedIds.has(id))) {
              const candidates = rel.requires_any
                .map((id) => byId.get(id))
                .filter((c) => c && canAdd(c));
              if (candidates.length > 0) {
                addChar(pickRandom(candidates));
                changed = true;
              }
            }
          } else if (rel.target_id && !usedIds.has(rel.target_id)) {
            if (addChar(byId.get(rel.target_id))) changed = true;
          }
        }
      }
    };

    resolveRequires();

    for (const candidate of shuffle(pool)) {
      if (deck.length >= playerCount) break;
      if (addChar(candidate)) {
        resolveRequires();
      }
    }

    if (deck.length === playerCount) {
      const check = validateDeck(deck, data);
      if (check.valid) {
        return {
          success: true,
          deck,
          meta: {
            useMummyDanceRule: deck.some((c) => c.set === 'mummy'),
            maskedCount: deck.filter((c) => c.tags?.includes('masked')).length,
            attempts: attempt + 1
          }
        };
      }
    }
  }

  return {
    success: false,
    deck: [],
    error: 'Không tìm được bộ hợp lệ với Set/Tier, Ban/Pick và số người chơi hiện tại.'
  };
}
