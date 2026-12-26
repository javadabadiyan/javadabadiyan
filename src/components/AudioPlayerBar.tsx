import {
  Download,
  MessageSquareText,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Track } from '../types';
import { formatSeconds } from '../utils/media';
import { CoverArt } from './CoverArt';

interface AudioPlayerBarProps {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  audioError: string | null;
  onTogglePlay: () => void;
  onSeek: (value: number) => void;
  onVolumeChange: (value: number) => void;
  onToggleMute: () => void;
  onPrev: () => void;
  onNext: () => void;
  onDownload: (track: Track) => void;
  onOpenDetails: (track: Track) => void;
  onClose: () => void;
}

export function AudioPlayerBar({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  audioError,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onPrev,
  onNext,
  onDownload,
  onOpenDetails,
  onClose,
}: AudioPlayerBarProps) {
  if (!track) return null;

  const progressMax = duration > 0 ? duration : 100;
  const progressValue = duration > 0 ? Math.min(currentTime, duration) : 0;

  return (
    <div
      role="region"
      aria-label="پخش‌کننده موسیقی"
      className="fixed bottom-0 inset-x-0 z-40 bg-[#0D0D10]/95 backdrop-blur-md border-t border-white/10"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-[72px] flex items-center justify-between gap-4">
        {/* Track Info */}
        <button
          type="button"
          onClick={() => onOpenDetails(track)}
          className="flex items-center gap-3 min-w-0 max-w-[40%] sm:max-w-[260px] text-right hover:opacity-90 transition-opacity cursor-pointer"
        >
          <CoverArt
            src={track.coverUrl}
            alt={track.title}
            className="w-11 h-11 rounded-md shrink-0 border border-white/10"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-sm font-semibold text-[#F4F4F5] truncate">{track.title}</p>
              {isPlaying && (
                <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                  <span className="eq-bar w-[2px] h-full bg-[#E5A93C] rounded-full" />
                  <span className="eq-bar w-[2px] h-full bg-[#E5A93C] rounded-full" />
                  <span className="eq-bar w-[2px] h-full bg-[#E5A93C] rounded-full" />
                </span>
              )}
            </div>
            <p className="text-xs text-[#A1A1AA] truncate">
              {audioError ? audioError : track.artist}
            </p>
          </div>
        </button>

        {/* Controls + Scrubber */}
        <div className="flex-1 flex flex-col items-center justify-center max-w-md min-w-0">
          <div className="flex items-center gap-3 sm:gap-4">
            <button
              type="button"
              onClick={onNext}
              aria-label="آهنگ بعدی"
              className="text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors p-1.5 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'توقف پخش' : 'پخش'}
              className="w-9 h-9 rounded-full bg-[#E5A93C] text-[#09090B] hover:bg-[#F0B94E] transition-colors flex items-center justify-center shrink-0 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current -mr-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="آهنگ قبلی"
              className="text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors p-1.5 cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 w-full mt-1" dir="ltr">
            <span className="text-[11px] font-mono tabular-nums text-[#A1A1AA] w-9 text-right">
              {formatSeconds(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={progressMax}
              step={0.5}
              value={progressValue}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="موقعیت پخش"
              className="audio-slider flex-1 h-2"
            />
            <span className="text-[11px] font-mono tabular-nums text-[#A1A1AA] w-9 text-left">
              {duration > 0 ? formatSeconds(duration) : track.duration || '00:00'}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-2 ml-2" dir="ltr">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'وصل صدا' : 'قطع صدا'}
              className="text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors p-1.5 cursor-pointer"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="میزان صدا"
              className="audio-slider w-20"
            />
          </div>

          <button
            type="button"
            onClick={() => onDownload(track)}
            aria-label="دانلود آهنگ"
            title="دانلود MP3"
            className="text-[#A1A1AA] hover:text-[#E5A93C] transition-colors p-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenDetails(track)}
            aria-label="متن ترانه و نظرات"
            title="متن ترانه و نظرات"
            className="hidden sm:inline-flex text-[#A1A1AA] hover:text-[#F4F4F5] transition-colors p-2 cursor-pointer"
          >
            <MessageSquareText className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پخش‌کننده"
            className="text-[#71717A] hover:text-[#F4F4F5] transition-colors p-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
