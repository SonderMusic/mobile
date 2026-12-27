const React = require('react');
const { View } = require('react-native');

const Video = React.forwardRef((props, ref) =>
  React.createElement(View, { ...props, ref }),
);
Video.displayName = 'Video';

module.exports = {
  __esModule: true,
  default: Video,
  Video,
  ResizeMode: {
    NONE: 'none',
    CONTAIN: 'contain',
    COVER: 'cover',
    STRETCH: 'stretch',
  },
};
