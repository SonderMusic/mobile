const Animated = {
  View: 'Animated.View',
  Text: 'Animated.Text',
  Image: 'Animated.Image',
  ScrollView: 'Animated.ScrollView',
  createAnimatedComponent: Component => Component,
};

module.exports = {
  ...Animated,
  default: Animated,
  createAnimatedComponent: Component => Component,
  useSharedValue: val => ({ value: val }),
  useAnimatedStyle: fn => (fn ? fn() || {} : {}),
  withSpring: val => val,
  withTiming: val => val,
  withDelay: (_, val) => val,
  withSequence: (...args) => args[0],
  withRepeat: val => val,
  cancelAnimation: () => {},
  runOnJS: fn => fn,
  Easing: {
    linear: () => {},
    ease: () => {},
    bezier: () => {},
    in: () => {},
    out: () => {},
    inOut: () => {},
  },
};
