export type ConnectedHeadset = { address: string; name: string };

export type AudioOutput = {
  id: number | string;
  kind: 'speaker' | 'wired' | 'usb' | 'hdmi' | 'bluetooth';
  name: string;
  address?: string;
  selected?: boolean;
};

const labels = {
  speaker: 'This phone',
  wired: 'Wired headphones',
  usb: 'USB audio',
  hdmi: 'HDMI',
  bluetooth: 'Bluetooth audio',
};

export function describeOutputs(
  outputs: AudioOutput[],
  connected: ConnectedHeadset[],
) {
  const remaining = new Set(connected);
  const routes = outputs.map(output => {
    const { kind, address } = output;
    let name = labels[kind];
    let identity = address;
    if (kind === 'bluetooth') {
      const match = connected.find(
        device =>
          remaining.has(device) &&
          (address && address !== '02:00:00:00:00:00'
            ? device.address.toLowerCase() === address.toLowerCase()
            : device.name === output.name),
      );
      if (match) {
        remaining.delete(match);
        identity = match.address;
      }
      name = match?.name || output.name || name;
    } else if (kind === 'usb' && output.name) {
      name = output.name;
    }
    return { ...output, address: identity, name, label: labels[kind] };
  });

  for (const device of remaining) {
    routes.push({
      ...device,
      id: device.address,
      kind: 'bluetooth',
      label: labels.bluetooth,
    });
  }
  const current =
    routes.find(route => route.selected) ??
    (routes.length === 1 && routes[0].selected === undefined
      ? routes[0]
      : undefined);
  return { routes, current };
}

// Older Android builds return the output list directly.
export function describeSnapshot(
  snapshot:
    | AudioOutput[]
    | { outputs?: AudioOutput[]; connected?: ConnectedHeadset[] }
    | null
    | undefined,
) {
  if (Array.isArray(snapshot)) return describeOutputs(snapshot, []);
  return describeOutputs(snapshot?.outputs ?? [], snapshot?.connected ?? []);
}
