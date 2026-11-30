// Local preview diagnostic enabled by the explicit trace link.
export function createVrTrace(params) {
  if (params.get('trace') !== 'xr' || !window.Worker) return null;
  const worker = new Worker(new URL('./vr-trace-worker.js', import.meta.url), { type: 'module' });
  const run = crypto.randomUUID();
  const hands = !params.has('nohands');
  let frame = 0;
  let draw = 0;
  let active = false;
  let insideRender = false;
  const initialHands = new Map();

  function mark(stage, detail = 0) {
    worker.postMessage({ run, hands, stage, frame, draw, detail, ms: Math.round(performance.now()) });
  }

  mark('page');
  return {
    mark,
    get active() { return active; },
    handSample(side, wrist, tip) {
      if (!wrist || !tip) return;
      const initial = initialHands.get(side);
      if (initial === null) return;
      if (!initial) {
        initialHands.set(side, [wrist.clone(), tip.clone()]);
      } else if (wrist.distanceToSquared(initial[0]) > .02 ** 2 ||
                 tip.distanceToSquared(initial[1]) > .02 ** 2) {
        initialHands.set(side, null);
        mark('hand-motion', side === 'left' ? 1 : 2);
      }
    },
    start(renderer) {
      const render = renderer.render;
      const renderDraw = renderer.renderBufferDirect;
      const onError = event => {
        mark('js-error', (event.lineno || 0) * 1000000 + (event.colno || 0));
      };
      window.addEventListener('error', onError);
      active = true;
      initialHands.clear();
      frame = 0;
      draw = 0;
      mark('enter');
      renderer.render = function (graph, camera) {
        if (!active || insideRender || !renderer.xr.isPresenting) return render.call(this, graph, camera);
        insideRender = true;
        frame++;
        draw = 0;
        mark('render', camera.layers.mask);
        try {
          const result = render.call(this, graph, camera);
          mark('render-return');
          return result;
        } catch (error) {
          mark('render-error');
          throw error;
        } finally {
          insideRender = false;
        }
      };
      renderer.renderBufferDirect = function (...args) {
        if (insideRender && (frame <= 64 || args[4]?.isSkinnedMesh)) {
          draw++;
          const geometry = args[2];
          const count = args[5]?.count ?? geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
          mark(args[4]?.isSkinnedMesh ? 'skin-draw' : 'draw', count);
        }
        return renderDraw.apply(this, args);
      };
      return stage => {
        active = false;
        mark(stage);
        window.removeEventListener('error', onError);
        renderer.render = render;
        renderer.renderBufferDirect = renderDraw;
      };
    }
  };
}
