# Technical references (MANDATORY study before implementing)

The user stressed that **the references are important**. Every implementing agent must open and read the
files listed for its area *before* writing code, and must cite in `PROGRESS.md` which reference
techniques it adopted (file + idea) and how it translated them to A-Frame/three.js + cannon-es + Web Audio.

The repos are cloned locally (read-only, do not copy code verbatim; respect licenses, reimplement ideas):
`/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/references/` (shortened below as `REF/`).

Web-page extractions (Alyx developer commentary, PhysX/Unity joint docs, liquid shader, Steam Audio,
FMOD) are summarized in `docs/interaction-framework/research/*.md`. Read the ones for your area.

## Agent A: physics hands, grabbing, throwing, two-handed, containers

| Reference | Files to read | What to take |
|---|---|---|
| Godot XR Tools | `REF/godot-xr-tools/addons/godot-xr-tools/hands/physics_hand.gd`, `hands/collision_hand.gd`, `hands/hand_physics_bone.gd`, `objects/pickable.gd`, `objects/grab_points/{grab_point_hand.gd,grab_point.gd,grab_driver.gd,grab.gd,grabber.gd}`, `functions/function_pickup.gd` | Collision hand that stays outside walls, grab-point selection by distance/priority, grab driver blending hand into the pose, ranged pickup, two-hand grabs (second hand), throw velocity averaging |
| HandsOnVR | `REF/HandsOnVR/HandsOnVR.Unity/Assets/HandsOnVR/Scripts/Core/{Grabber.cs,Grabbable.cs,GrabAnchor.cs,GrabAttacher.cs,HandController.cs}`, `Scripts/Physics/{FollowJoint.cs,ButtonPhysics.cs}`, `Scripts/Utils/AngularLimits.cs` | Physical hand vs tracked hand separation, grab anchors with authored poses, joint-follow |
| HPTK | `REF/HPTK/Runtime/Physics/{Pheasy.cs,TargetConstraint.cs,JointSettings.cs}`, `Runtime/Helpers/PhysHelpers.cs`, `Runtime/Modules/Part/Puppet/PuppetController.cs`, `Runtime/Modules/Part/ContactDetection/ContactDetectionController.cs` | Spring/damper targeting with force limits, recovery when tracked and physical hands diverge, contact detection per finger |
| MinimalHandPhysics | `REF/MinimalHandPhysics/Assets/MinimalHandPhysics/Scripts/{ProxyHand.cs,SlaveBone.cs}` | Minimal velocity-driven physical hand following a proxy |
| VRPhysicsHands | `REF/VRPhysicsHands/Scripts/{HandEmulator.cs,OculusTouchInput.cs,HandBoneValues.cs}` | Finger curl from controller input, physics hand bones |
| adaptive-hands | `REF/adaptive-hands/Packages/com.jeremiah-stevens.adaptive-hands/Runtime/Scripts/{FollowHand.cs,RiggedHand.cs}`, `REF/adaptive-hands/Assets/VRTemplateAssets/Scripts/XRKnob.cs` | Fingers stopping on contact (adaptive pose), knob rotation driven by hand twist |
| Research notes | `research/physics-joints-xr.md`, `research/physx-best-practices.md` (kinematic vs dynamic hand, mass ratio < 10, breakable joints, drives), `research/alyx-commentary.md` | PhysX stacking/mass-ratio/solver rules, XR grab attach & throw smoothing, Alyx hand/grab design decisions |

## Agent B: mechanisms, doors, drawers, wardrobe, laptop, breakables, liquids

| Reference | Files to read | What to take |
|---|---|---|
| Godot XR Tools interactables | `REF/godot-xr-tools/addons/godot-xr-tools/interactables/{interactable_hinge.gd,interactable_slider.gd,interactable_handle.gd,interactable_handle_driven.gd,interactable_joystick.gd}` | Hinge/slider driven by the grabbing hand with limits, handle follows hand, snapping/latch behaviour |
| adaptive-hands XRKnob | `REF/adaptive-hands/Assets/VRTemplateAssets/Scripts/XRKnob.cs` | Twist-to-rotate knob (door knob latch) |
| HandsOnVR | `Scripts/Utils/AngularLimits.cs`, `Scripts/Physics/ButtonPhysics.cs` | Angular limits, physical buttons (laptop keys, alarm clock) |
| HPTK constraints | `REF/HPTK/Runtime/Physics/Extensions/{AngularConstraint.cs,LinealConstraint.cs}` | Revolute/prismatic constraint implementations |
| Liquid shader | `REF/UnityShaders/Liquid.shader` + `research/liquid-and-audio.md` | World-space fill plane, wobble, foam line, back faces as the liquid top |
| Blender Cell Fracture | blender is on PATH; use `bpy.ops.object.add_fracture_cell_objects` (enable `object_fracture_cell` / extension `cell_fracture`) or a scripted bisect fallback | Pre-fractured pieces for laptop screen/casing, mugs, glass |
| Research notes | `research/physics-joints-xr.md` (Hinge/Configurable joints, joint break forces), `research/alyx-commentary.md` (analog animated interactables, liquids) | |

## Agent C: sound

| Reference | Files to read | What to take |
|---|---|---|
| Steam Audio | `REF/steam-audio/core/src/core/{api_direct_effect.*,direct_effect.*,api_hrtf.*}` and `REF/steam-audio/unity` docs; `research/liquid-and-audio.md` | Occlusion + transmission (per-band filter when a door closes), distance attenuation, HRTF, reverb per room |
| Godot XR Tools audio | `REF/godot-xr-tools/addons/godot-xr-tools/audio/{pickable_audio.gd,pickable_audio_type.gd}` | Pickup/drop/hit audio by velocity, per-type sound sets |
| FMOD concepts | `research/liquid-and-audio.md` | Parameters, multi/scatterer instruments, randomization, adaptive music layers |
| Alyx commentary | `research/alyx-commentary.md` | ~2000 physics sounds, velocity/surface-driven impact selection, horror ambience |
| Guide | `REFERENCE_GUIDE.md` §4 | Material interaction matrix, continuous sounds, AudioDirector |
