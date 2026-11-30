import React, { useCallback } from 'react';
import Branding from './Branding.jsx';
import SimpleText from './SimpleText.jsx';
import Poster from './Poster.jsx';
import VideoLoop from './VideoLoop.jsx';
import LiveClasses from './LiveClasses.jsx';
import ClassSchedule from './ClassSchedule.jsx';
import Attendance from './Attendance.jsx';
import Testimonials from './Testimonials.jsx';
import Toppers from './Toppers.jsx';
import Countdown from './Countdown.jsx';
import AiHighlights from './AiHighlights.jsx';

// content_type → renderer. Keep in step with KNOWN_TYPES in lib/playlist.js;
// anything not listed there never reaches this map (it is skipped silently).
const SLIDES = {
  BRANDING: Branding,
  SIMPLE_TEXT: SimpleText,
  POSTER: Poster,
  VIDEO: VideoLoop,
  LIVE_CLASSES: LiveClasses,
  CLASS_SCHEDULE: ClassSchedule,
  ATTENDANCE: Attendance,
  TESTIMONIALS: Testimonials,
  TOPPERS: Toppers,
  COUNTDOWN: Countdown,
  AI_HIGHLIGHTS: AiHighlights,
};

// A slide that throws while rendering is skipped like one whose media failed:
// a TV never shows an error.
class SlideBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function Slide({ item, slideKey, onSkip }) {
  const onFail = useCallback(() => onSkip?.(slideKey), [onSkip, slideKey]);
  const Comp = SLIDES[item.content_type];
  if (!Comp) return null;
  return (
    <SlideBoundary onFail={onFail}>
      <Comp item={item} data={item.data || {}} onFail={onFail} />
    </SlideBoundary>
  );
}

export default React.memo(Slide);
