import type { PositionFacts, RiskAssessment } from '../chess/detectors/featureExtractor';
import type { MoveClassification } from '../chess/moveClassifier';
import type { LanguageCode } from '../db/schema';

export interface CandidateExplanation {
  strategicIdeas: string[];
  pros: string[];
  cons: string[];
  riskLabel: string;
  verdict: string;
}

export interface MistakeExplanation {
  whatHappened: string;
  opponentThreat: string;
  whyInaccurate: string;
  betterMoveSan: string;
  whyBetterWorks: string;
}

const RISK_LABELS: Record<LanguageCode, Record<RiskAssessment, string>> = {
  ar: {
    solid: 'صلب وآمن',
    positional: 'موضعي متزن',
    tactical: 'تكتيكي',
    sharp: 'حاد وعالي المخاطرة',
    inaccurate: 'غير دقيق نسبياً',
  },
  en: {
    solid: 'Solid & Safe',
    positional: 'Positional',
    tactical: 'Tactical',
    sharp: 'Sharp & Risky',
    inaccurate: 'Potentially Inaccurate',
  },
};

export function explainCandidateMove(
  facts: PositionFacts,
  lang: LanguageCode,
): CandidateExplanation {
  const ideas: string[] = [];
  const pros: string[] = [];
  const cons: string[] = [];

  if (lang === 'ar') {
    if (facts.isCastle) ideas.push('تأمين الملك عبر التبييت وإشراك الرخ.');
    if (facts.positional.developedMinorPiecesDelta > 0) {
      ideas.push('تطوير قطعة خفيفة نحو الميادين الفعّالة.');
    }
    if (facts.positional.centerControlCount >= 3) {
      ideas.push('تعزيز السيطرة على المربعات المركزية (d4, d5, e4, e5).');
    }
    if (facts.positional.openFilesControlled.length > 0) {
      ideas.push(`تنشيط الرخ على العمود المفتوح (${facts.positional.openFilesControlled.join('، ')}).`);
    }
    if (facts.positional.passedPawns.length > 0) {
      ideas.push(`دفع أو دعم البيدق السالك (${facts.positional.passedPawns.join('، ')}).`);
    }
    for (const t of facts.tactics) {
      if (t.side === facts.moverColor && t.kind !== 'back-rank-threat') {
        ideas.push(t.descriptionAr);
      }
    }
    if (ideas.length === 0) {
      ideas.push('تحسين تموضع القطع وتنسيقها وفق حسابات المحرك؛ الفكرة الموضعية دقيقة وغير ظاهرة كتكتيك مباشر.');
    }

    if (facts.positional.materialDeltaForMover > 0) {
      pros.push(`كسب مادي صافي (+${facts.positional.materialDeltaForMover} نقطة).`);
    }
    if (facts.positional.hasBishopPair) pros.push('الاحتفاظ بميزة الفيلين.');
    if (facts.isCheck) pros.push('تكسب نقلة إجبارية بكش للملك.');
    if (facts.positional.endgameNotesAr.length > 0) {
      pros.push(...facts.positional.endgameNotesAr);
    }
    if (pros.length === 0) {
      pros.push('تحافظ على توازن الموقف ومرونة الخيارات القادمة.');
    }

    if (facts.positional.materialDeltaForMover < 0) {
      cons.push(`تضحية أو خسارة مادية فورية (${facts.positional.materialDeltaForMover}).`);
    }
    if (facts.positional.kingSafetyWarning) {
      cons.push('يبقى عمود الملك مفتوحاً مما يتطلب حذراً دفاعياً.');
    }
    if (facts.positional.isolatedPawns.length > 0) {
      cons.push(`تترك بيدقاً معزولاً في (${facts.positional.isolatedPawns.join('، ')}).`);
    }
    if (facts.positional.doubledPawnFiles.length > 0) {
      cons.push(`بيادق مضاعفة على العمود (${facts.positional.doubledPawnFiles.join('، ')}).`);
    }
    for (const t of facts.tactics) {
      if (t.kind === 'hanging-piece' && t.side !== facts.moverColor) {
        cons.push(t.descriptionAr);
      }
    }
    if (cons.length === 0 && facts.expectedScoreLossFromBest > 2) {
      cons.push(`أقل دقة من أفضل خيار بفارق ${facts.expectedScoreLossFromBest.toFixed(1)}% في النتيجة المتوقعة.`);
    }
    if (cons.length === 0) {
      cons.push('لا توجد ثغرات مادية أو تكتيكية ظاهرة من التحليل المحلي.');
    }

    const verdict =
      facts.expectedScoreLossFromBest <= 1.0
        ? 'أقوى خيار متاح حسب التحليل.'
        : facts.expectedScoreLossFromBest <= 3.5
          ? 'نقلة قوية جداً وقابلة للعب.'
          : facts.expectedScoreLossFromBest <= 7.0
            ? 'خيار مقبول لكنه أضعف قليلاً من الخيار الأول.'
            : 'تتنازل عن جزء ملحوظ من الأفضلية.';

    return {
      strategicIdeas: ideas,
      pros,
      cons,
      riskLabel: RISK_LABELS.ar[facts.risk],
      verdict,
    };
  }

  // English
  if (facts.isCastle) ideas.push('Safeguards the king via castling and activates the rook.');
  if (facts.positional.developedMinorPiecesDelta > 0) {
    ideas.push('Develops a minor piece into active play.');
  }
  if (facts.positional.centerControlCount >= 3) {
    ideas.push('Strengthens control over central squares (d4, d5, e4, e5).');
  }
  if (facts.positional.openFilesControlled.length > 0) {
    ideas.push(`Places a rook on open file(s): ${facts.positional.openFilesControlled.join(', ')}.`);
  }
  if (facts.positional.passedPawns.length > 0) {
    ideas.push(`Creates/advances passed pawn(s) on ${facts.positional.passedPawns.join(', ')}.`);
  }
  for (const t of facts.tactics) {
    if (t.side === facts.moverColor && t.kind !== 'back-rank-threat') {
      ideas.push(t.descriptionEn);
    }
  }
  if (ideas.length === 0) {
    ideas.push(
      'Improves deep piece coordination according to engine calculation; no single simple heuristic motif dominates.',
    );
  }

  if (facts.positional.materialDeltaForMover > 0) {
    pros.push(`Net immediate material gain (+${facts.positional.materialDeltaForMover}).`);
  }
  if (facts.positional.hasBishopPair) pros.push('Preserves the bishop pair.');
  if (facts.isCheck) pros.push('Gains forcing tempo with check.');
  if (facts.positional.endgameNotesEn.length > 0) {
    pros.push(...facts.positional.endgameNotesEn);
  }
  if (pros.length === 0) {
    pros.push('Maintains solid structural balance and piece flexibility.');
  }

  if (facts.positional.materialDeltaForMover < 0) {
    cons.push(`Immediate material deficit (${facts.positional.materialDeltaForMover}).`);
  }
  if (facts.positional.kingSafetyWarning) {
    cons.push('Leaves the king file open, requiring defensive care.');
  }
  if (facts.positional.isolatedPawns.length > 0) {
    cons.push(`Leaves isolated pawn(s) on ${facts.positional.isolatedPawns.join(', ')}.`);
  }
  if (facts.positional.doubledPawnFiles.length > 0) {
    cons.push(`Creates doubled pawns on file(s) ${facts.positional.doubledPawnFiles.join(', ')}.`);
  }
  for (const t of facts.tactics) {
    if (t.kind === 'hanging-piece' && t.side !== facts.moverColor) {
      cons.push(t.descriptionEn);
    }
  }
  if (cons.length === 0 && facts.expectedScoreLossFromBest > 2) {
    cons.push(`Drops ~${facts.expectedScoreLossFromBest.toFixed(1)}% expected score compared to best move.`);
  }
  if (cons.length === 0) {
    cons.push('No obvious tactical or material concessions detected locally.');
  }

  const verdict =
    facts.expectedScoreLossFromBest <= 1.0
      ? 'Top engine choice.'
      : facts.expectedScoreLossFromBest <= 3.5
        ? 'Very strong, accurate alternative.'
        : facts.expectedScoreLossFromBest <= 7.0
          ? 'Playable, slightly less accurate than the top line.'
          : 'Concedes noticeable expected score.';

  return {
    strategicIdeas: ideas,
    pros,
    cons,
    riskLabel: RISK_LABELS.en[facts.risk],
    verdict,
  };
}

export function explainInaccurateMove(params: {
  playedFacts: PositionFacts;
  bestFacts: PositionFacts | null;
  classification: MoveClassification;
  opponentReplySan?: string;
  opponentReplyFacts?: PositionFacts | null;
  lang: LanguageCode;
}): MistakeExplanation {
  const { playedFacts, bestFacts, classification, opponentReplySan, opponentReplyFacts, lang } = params;
  const bestSan = bestFacts?.moveSan ?? '—';

  const hangingFromPlayed = playedFacts.tactics.find(
    (t) => t.kind === 'hanging-piece' && t.side !== playedFacts.moverColor,
  );
  const oppTactic = opponentReplyFacts?.tactics.find((t) => t.side === opponentReplyFacts.moverColor);

  if (lang === 'ar') {
    const classLabel =
      classification === 'blunder'
        ? 'خطأ فادح'
        : classification === 'mistake'
          ? 'خطأ'
          : 'عدم دقة';

    const whatHappened = `لعبت ${playedFacts.moveSan}، وصُنّفت كـ${classLabel} بفقدان ${playedFacts.expectedScoreLossFromBest.toFixed(1)}% من النتيجة المتوقعة.`;
    const opponentThreat = oppTactic
      ? `بعد ${opponentReplySan ?? ''}، ${oppTactic.descriptionAr}`
      : opponentReplySan
        ? `يستطيع الخصم الرد بقوة عبر ${opponentReplySan} للضغط على الموقف.`
        : 'يستغل الخصم التفريع المفضل لديه لتقليص فرصك.';

    const whyInaccurate = hangingFromPlayed
      ? hangingFromPlayed.descriptionAr
      : playedFacts.positional.kingSafetyWarning
        ? 'تعرّض الملك لخطر إضافي دون تعويض تكتيكي واضح.'
        : 'تسمح بضعف تكتيكي أو تفوّت رداً أنشط؛ المحرك يظهر تفوقاً أوضح للخصم.';

    const bestExplain = bestFacts ? explainCandidateMove(bestFacts, 'ar') : null;
    const whyBetterWorks = bestExplain
      ? bestExplain.strategicIdeas.slice(0, 2).join(' ')
      : 'تحافظ على أفضلية الموقف حسب خط المحرك.';

    return {
      whatHappened,
      opponentThreat,
      whyInaccurate,
      betterMoveSan: bestSan,
      whyBetterWorks,
    };
  }

  const classLabelEn =
    classification === 'blunder' ? 'blunder' : classification === 'mistake' ? 'mistake' : 'inaccuracy';

  const whatHappened = `You played ${playedFacts.moveSan}, classified as a ${classLabelEn} (${playedFacts.expectedScoreLossFromBest.toFixed(1)}% expected score loss).`;
  const opponentThreat = oppTactic
    ? `With ${opponentReplySan ?? 'the best reply'}, ${oppTactic.descriptionEn}`
    : opponentReplySan
      ? `Opponent can reply strongly with ${opponentReplySan} to seize initiative.`
      : 'Opponent gains practical counterplay in the resulting line.';

  const whyInaccurate = hangingFromPlayed
    ? hangingFromPlayed.descriptionEn
    : playedFacts.positional.kingSafetyWarning
      ? 'Exposes your king without adequate compensation.'
      : 'Allows a stronger opponent reply or misses a more active resource.';

  const bestExplain = bestFacts ? explainCandidateMove(bestFacts, 'en') : null;
  const whyBetterWorks = bestExplain
    ? bestExplain.strategicIdeas.slice(0, 2).join(' ')
    : 'Preserves stronger evaluation and piece coordination.';

  return {
    whatHappened,
    opponentThreat,
    whyInaccurate,
    betterMoveSan: bestSan,
    whyBetterWorks,
  };
}
