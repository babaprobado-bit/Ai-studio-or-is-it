export const TOOL_ACCESS = Object.freeze({
  screenshot: 'read',
  get_window_list: 'read',
  mouse_move: 'write',
  mouse_drag: 'write',
  mouse_click: 'write',
  type_text: 'write',
  key_press: 'write'
});

const KEY_NAMES = new Set([
  'Enter', 'Return', 'Tab', 'Escape', 'Backspace', 'Delete', 'Space',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End',
  'PageUp', 'PageDown', 'Insert', 'CapsLock', 'PrintScreen',
  ...Array.from({ length: 12 }, (_, index) => 'F' + (index + 1))
]);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(label + ' must be an object');
  }
}

function assertOnlyKeys(value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new TypeError('Unsupported argument: ' + key);
  }
}

function coordinate(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 16384) {
    throw new TypeError(name + ' must be an integer from 0 to 16384');
  }
}

export function validateToolArguments(tool, args = {}) {
  if (!Object.hasOwn(TOOL_ACCESS, tool)) {
    throw new TypeError('Tool is not enabled in PocketPC AI: ' + tool);
  }
  assertObject(args, 'arguments');

  switch (tool) {
    case 'screenshot': {
      assertOnlyKeys(args, ['x', 'y', 'width', 'height']);
      if (args.x !== undefined) coordinate(args.x, 'x');
      if (args.y !== undefined) coordinate(args.y, 'y');
      for (const name of ['width', 'height']) {
        if (args[name] !== undefined &&
            (!Number.isInteger(args[name]) || args[name] < 1 || args[name] > 8192)) {
          throw new TypeError(name + ' must be an integer from 1 to 8192');
        }
      }
      return { ...args };
    }
    case 'get_window_list':
      assertOnlyKeys(args, []);
      return {};
    case 'mouse_move':
      assertOnlyKeys(args, ['x', 'y']);
      coordinate(args.x, 'x');
      coordinate(args.y, 'y');
      return { x: args.x, y: args.y };
    case 'mouse_drag': {
      assertOnlyKeys(args, ['from_x', 'from_y', 'to_x', 'to_y', 'button']);
      coordinate(args.from_x, 'from_x');
      coordinate(args.from_y, 'from_y');
      coordinate(args.to_x, 'to_x');
      coordinate(args.to_y, 'to_y');
      const button = args.button ?? 'left';
      if (!['left', 'right', 'middle'].includes(button)) {
        throw new TypeError('button must be left, right or middle');
      }
      return {
        from_x: args.from_x,
        from_y: args.from_y,
        to_x: args.to_x,
        to_y: args.to_y,
        button
      };
    }
    case 'mouse_click': {
      assertOnlyKeys(args, ['x', 'y', 'button', 'click_count']);
      coordinate(args.x, 'x');
      coordinate(args.y, 'y');
      const button = args.button ?? 'left';
      const clickCount = args.click_count ?? 1;
      if (!['left', 'right', 'middle'].includes(button)) {
        throw new TypeError('button must be left, right or middle');
      }
      if (![1, 2].includes(clickCount)) {
        throw new TypeError('click_count must be 1 or 2');
      }
      return { x: args.x, y: args.y, button, click_count: clickCount };
    }
    case 'type_text':
      assertOnlyKeys(args, ['text']);
      if (typeof args.text !== 'string' || args.text.length < 1 || args.text.length > 1200 ||
          args.text.includes('\u0000')) {
        throw new TypeError('text must contain between 1 and 1200 safe characters');
      }
      return { text: args.text };
    case 'key_press': {
      assertOnlyKeys(args, ['key', 'modifiers']);
      const key = args.key;
      const modifiers = args.modifiers ?? [];
      if (typeof key !== 'string' || key.length > 24 ||
          !(KEY_NAMES.has(key) || /^[a-zA-Z0-9]$/.test(key))) {
        throw new TypeError('Unsupported key name');
      }
      if (!Array.isArray(modifiers) || modifiers.length > 3 ||
          modifiers.some((item) => !['ctrl', 'alt', 'shift', 'meta'].includes(item))) {
        throw new TypeError('Unsupported keyboard modifiers');
      }
      return { key, modifiers: [...new Set(modifiers)] };
    }
    default:
      throw new TypeError('Unsupported tool');
  }
}

export function accessForTool(tool) {
  return TOOL_ACCESS[tool] ?? null;
}