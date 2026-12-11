# Roxo clip art pass — web reference index

Recorded 2026-12-11 for the T15 art pass: each pose family is checked against a
real reference before deciding keep/fix. Only pose *families* with a link here
were opened; the linked page's written description (knee splay, elbow height,
hand placement, silhouette) is what was compared to the authored clip.

## Sitting cross-legged (base pose for every seated clip)

- https://aiposegallery.com/poses/cross-legged-floor — "the two shins fold in
  front of the body and the knees drop toward the floor, which widens the base
  and lowers the whole figure".
- https://posemaker.org/pose/couple-cross-legged-embrace
- https://anatomyofasketch.com/how-to-draw-sitting-poses-ultimate-guide — side
  view of a cross-legged floor sit.

Takeaway: knees splayed wide, feet tucked forward, hips low. Matches
`pose_seated` (knees at ±0.33, feet at y≈−0.48, hips at z≈0.41).

## Arms crossed

- https://posemaker.org/pose/arms-crossed — "folds both forearms level across
  the body **below the chest**, each hand gripping the opposite arm just above
  the elbow".
- https://killpose.com/reference/arms-crossed — "tucking your arms in front of
  your chest".
- https://aiposegallery.com/poses/standing-arms-crossed — closed body language:
  hands hidden, forearms contained.

Takeaway: forearms cross in front of the chest, hands on the opposite upper
arm. The authored `Seated_CrossArms` hands do land on the opposite side
(x = ±0.156) but the elbows ride up to shoulder height and the hands drop to
belly height (z ≈ 0.60), which reads as a self-hug rather than a fold — fixed.
QA (D6) then found the forearms buried in the vest (targets at y = −0.10); the
fold now sits in front of the chest (y ≈ −0.3), left hand over the right upper
arm, right hand under at the left elbow.

## Shrug

- https://posereference.org/pose/shrugging — "shoulders raised, both forearms
  held out to the sides with the palms up and the elbows bent at the waist,
  head tilted to one side".
- https://squigglings.com/draw/shrugging-person — "**High shoulders, close to
  the ears, are what make a shrug**… hands with the palms up".
- https://bodysketches.com/poses/standing-shrug-palms-open — "raised shoulders,
  wrist rotation".

Takeaway: the raised shoulder is the defining read; arms out + palms up is
secondary. The authored `Seated_Shrug` gets arms-out + palms-up, but its
`Shoulder` rotation pitches the clavicle forward instead of lifting it.

## Laughing

- (gesture family — no single canonical page; the authored read is head-back +
  chest bounce + hand to belly, which is standard). Compared against the
  general "hand to belly, head back" laugh.

## Pointing / waving / checking a phone

- General gesture references (arm extension, raised hand, both-hands-in-lap).
  Compared against the authored `Seated_Point` (extended arm), `Seated_Wave`
  (raised hand), `Seated_CheckPhone` (both hands together, head down).

Takeaway for Wave (QA D7): a wave is a raised hand beside the head, elbow bent,
palm out — not an arm held forward. The hand now sits out past the afro at ear
height and the forearm swings about the elbow.

Takeaway for CheckPhone: when both hands hold a phone in front, the elbows
stay down at the sides — the authored clip let the elbows flare up to face
height.

## Disgust recoil

- General "recoil, hands up, palms out" reaction reference. The authored
  `Seated_Disgust` (hands up, head back) matches.

## Head pain

- https://aacil.neocities.org/Pain/parts — "holding their hands to their head".
- https://posemaker.org/pose/sitting-knee-up-head-in-hand
- https://posemy.art/holding-head-poses/

Takeaway: hands go to the sides/temples of the head, elbows out at head level.
The authored `Seated_Pain_Head` placed the hands in front of the mouth, below
the elbows — fixed.

## Dizzy sway

- General "dizzy / balance sway, arms out" reference. Authored `Seated_Dizzy`
  and `Stand_Dizzy` (circular torso/head sway, arms out for balance) match.

## Lean back (seated recoil / "step back")

- https://posemy.art/sitting-on-the-floor-poses/ — leaning-back seated support.
- General "recoil away from something" reaction: body leans back, arms do not
  reach toward the stimulus.

Takeaway: `Seated_LeanBack` is the seated "recua o corpo" (recoil). The
authored clip leaned the torso back but reached the arms **forward-down**
toward the stimulus — fixed to arms out/back for balance.

## Standing up from the floor / sitting down

- https://jabbertoon.com/moves/stand-up — "the feet drawn in, the body rocked
  forward over them with the arms reaching out, a squat, then up".
- https://cosindra.ai/motionsmith/motions/stand-up-floor — "gets up from
  sitting cross-legged on the floor".
- https://3dposer.com/poses/standing-poses/standing-up

Takeaway: feet draw in, arms reach out, then a squat up. The authored
`Stand_Up_From_Floor` (feet slide back under the hips, root rises, arms out)
and `Sit_Down_To_Floor` (reverse) match; arms out to the sides is the correct
"propel upward" read.

## Get up from the back / front (ragdoll recovery)

- https://animationreference.org/video/LBTFOM23MKGHW — lie down → get up.
- https://3dposer.com/poses/lying-poses/getting-up — "lay in the ribcage and
  pelvis… relaxed curve of the spine".
- https://animationreference.org/tags/get-up

Takeaway: the recovery starts with the torso on the ground (head/hips low),
then sits up and stands. The authored `GetUp_From_Back` / `GetUp_From_Front`
start with the head ~0.7 m off the ground (a reclined sit, not a lie) — fixed
to a flatter start. QA (D10) then found the body still rose stiff about the
feet; both clips were re-authored as a floor-to-stand path (roll to the hip or
push to all fours, plant a hand/knee, hips over the feet, stand).

## Turn away to leave / step back (standing)

- General "turn and walk away" / "step back" reference. Authored
  `Stand_Disgust_Leave` (120° pivot) and `Stand_StepBack` (root shift back and
  return) match.
