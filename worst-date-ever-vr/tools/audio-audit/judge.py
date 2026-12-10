"""Does each sound file sound like its name? Compares PANNs/AudioSet labels
(from classify.py) with the labels a correct recording of that thing gets.
Usage: python judge.py classify.json [path-substring]"""
import json, re, sys
EXPECT = [  # (file pattern, acceptable label keywords)
    (r"music/|bar-radio|koto", r"music|guitar|piano|keyboard|plucked|zither|koto|synth|instrument|jazz|radio"),
    (r"park-spring", r"bird|speech|animal|chirp|outside|vehicle"),
    (r"murmur|crowd", r"speech|chatter|crowd|babble|conversation|hubbub|restaurant"),
    (r"clinks|cutlery", r"dishes|cutlery|glass|chink|clink|silverware|pots|ding|tick"),
    (r"room-tone|sushi-room", r"noise|hum|rumble|air|silence|mains|ventilation|white|pink|inside"),
    (r"crickets", r"cricket|insect|chirp|night|animal"),
    (r"street-traffic", r"traffic|vehicle|car|road|motor|engine|bus|truck"),
    (r"wind-leaves", r"wind|rustl|leaves|outside|noise"),
    (r"knife-board|chop", r"chop|knife|cutting|wood|tap|knock|clatter|dishes"),
    (r"bistro-clock", r"tick|clock|tick-tock|metronome"),
    (r"bistro-fan", r"fan|mechanical|air|hum|noise|motor|engine|vacuum|ventilation"),
    (r"bistro-kitchen-door", r"door|squeak|creak|slam|swing|knock|thump"),
    (r"bistro-kitchen", r"dishes|pots|kitchen|cutlery|clatter|frying|sizzle|speech|chop|water"),
    (r"register", r"cash register|ding|bell|ring|chime|coin|cash|typing|mechanisms"),
    (r"waiter-murmur", r"speech|conversation|chatter|male|female|babble"),
    (r"break/glass", r"glass|shatter|breaking|smash|chink"),
    (r"break/ceramic", r"breaking|shatter|smash|dishes|crack|glass|chink"),
    (r"break/plastic", r"breaking|crack|crushing|crumpling|plastic|smash|clatter|tap"),
    (r"break/electronics", r"breaking|shatter|smash|crash|glass|electronic|crack|clatter"),
    (r"impact/glass", r"glass|chink|clink|ding|tap|knock"),
    (r"impact/ceramic", r"dishes|chink|clink|glass|tap|knock|ding|clatter"),
    (r"impact/metal", r"metal|clang|ding|bell|chink|clink|tap|knock|jingle"),
    (r"impact/wood|impact/tile", r"knock|tap|wood|thump|clatter|slap|chop|door"),
    (r"impact/(paper|cloth)", r"rustl|thump|slap|tap|knock|clothing|paper|crumpl|flap"),
    (r"impact/plastic", r"tap|knock|click|clatter|plastic|thump"),
    (r"scrape|rolling", r"scrap|rub|roll|grind|squeak|rattle|noise|clatter|slid|sawing|friction"),
    (r"liquid/pour|liquid/slosh", r"water|pour|liquid|splash|gurgl|trickle|fill|drip|stream"),
    (r"liquid/sip|liquid/swallow", r"drink|slurp|gulp|swallow|sip|water|liquid|mouth|chewing|breath"),
    (r"drawer|wardrobe|hinge|lid", r"drawer|cupboard|door|squeak|creak|slid|wood|knock|click|thump|rattle"),
    (r"door-|knob|latch", r"door|knock|click|creak|slam|latch|squeak|mechanisms|thump"),
    (r"key-|/key", r"keys|jingle|jangle|metal|chink|clink|coin"),
    (r"laptop", r"typing|computer|keyboard|click|tap|knock|thump"),
    (r"cloth-rustle", r"rustl|clothing|cloth|zipper|crumpl|flap"),
    (r"paper-rustle", r"paper|rustl|crumpl|page|book"),
    (r"ui/click", r"click|tick|tap|knock|clicking"),
    (r"heartbeat", r"heart|beat|thump|thud|bass drum|drum"),
    (r"tinnitus", r"sine|tone|beep|ringing|whistl|hum|buzz|electronic tuner|tinnitus"),
    (r"horror/step", r"walk|footstep|step|knock|thump|tap|shuffle"),
    (r"horror/creak", r"creak|squeak|door|wood"),
    (r"horror/knock", r"knock|door|tap|thump|wood"),
    (r"horror/whisper", r"whisper|speech|breath|wind"),
    (r"horror/(drone|stinger|jumpscare)", r"music|drone|noise|synth|ambient|orchestra|cymbal|rumble|scary|bang|crash|hum"),
]
data = json.load(open(sys.argv[1]))
needle = sys.argv[2] if len(sys.argv) > 2 else "/public/assets/audio/"
bad = good = 0
for path, row in sorted(data.items()):
    if needle not in path: continue
    rel = path.split("/assets/audio/")[-1]
    want = next((w for p, w in EXPECT if re.search(p, rel)), None)
    labels = [e["label"] for e in row.get("events", [])[:5]]
    if want is None: print("  (no expectation)", rel, labels); continue
    ok = any(re.search(want, l, re.I) for l in labels)
    good += ok; bad += not ok
    if not ok: print(f"MISMATCH {rel:44s} heard as: {', '.join(f'{e['label']} {e['max']:.2f}' for e in row.get('events', [])[:4]) or 'nothing above 0.04'}")
print(f"\n{good} match, {bad} mismatch")
