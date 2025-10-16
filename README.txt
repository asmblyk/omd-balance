# Balance MVP — GLB Loader (Three.js + cannon-es)

## How to run locally
Because browsers block file:// fetches, please run a local server in this folder.

### Option A: Python (built-in)
```bash
cd rock_balance_3d
python3 -m http.server 8000
# then open http://localhost:8000/index.html
```

### Option B: VS Code Live Server
- Open the folder in VS Code
- Right-click `index.html` -> "Open with Live Server"

## Controls
- `1–5`: Select which GLB to spawn
- `← →`: Move held object horizontally
- `[ ]`: Yaw (rotate) the held object
- `Space`: Drop
- `R`: Reset

Gamepad (DualShock/DualSense):
- Left stick: Move
- L2/R2: Rotate
- ✕: Drop

## Notes
- Collider uses a Trimesh built from your GLB; for better performance later, consider a low-poly convex collider.
- HUD shows real-time scoring: Total, φ ratio, verticality, stability, and height.
