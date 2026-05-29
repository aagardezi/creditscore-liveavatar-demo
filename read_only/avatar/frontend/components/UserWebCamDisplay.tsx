import React, { useEffect, useRef, useState, useCallback } from 'react';

interface Props {
  isVisible: boolean;
  deviceId: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
}

export const UserWebCamDisplay: React.FC<Props> = ({ isVisible, deviceId, videoRef }) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const activeVideoRef = videoRef || localVideoRef;
  const streamRef = useRef<MediaStream | null>(null);

  // Dragging state
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, startPosX: 0, startPosY: 0 });

  useEffect(() => {
    let mounted = true;

    const startVideo = async () => {
      if (!isVisible) {
        stopVideo();
        return;
      }

      try {
        const constraints: MediaStreamConstraints = {
          video: deviceId ? { deviceId: { exact: deviceId } } : true
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);

        if (mounted && activeVideoRef.current) {
          activeVideoRef.current.srcObject = stream;
          streamRef.current = stream;
        } else {
          // If unmounted while waiting for stream
          stream.getTracks().forEach(track => track.stop());
        }
      } catch (err) {
        console.error("Error accessing webcam:", err);
      }
    };

    const stopVideo = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
      if (activeVideoRef.current) {
        activeVideoRef.current.srcObject = null;
      }
    };

    startVideo();

    return () => {
      mounted = false;
      stopVideo();
    };
  }, [isVisible, deviceId, activeVideoRef]);

  const handleMouseDown = (e: React.MouseEvent) => {
    // Only allow left click for mouse events
    if ('button' in e && e.button !== 0) return;

    setIsDragging(true);
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    dragStartRef.current = {
      x: clientX,
      y: clientY,
      startPosX: position.x,
      startPosY: position.y
    };
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging) return;

    // Prevent default to avoid scrolling on touch devices while dragging
    if ('touches' in e && e.cancelable) {
      e.preventDefault();
    }

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    const dx = clientX - dragStartRef.current.x;
    const dy = clientY - dragStartRef.current.y;

    setPosition({
      x: dragStartRef.current.startPosX + dx,
      y: dragStartRef.current.startPosY + dy
    });
  }, [isDragging]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      window.addEventListener('touchmove', handleMouseMove, { passive: false });
      window.addEventListener('touchend', handleMouseUp);
    } else {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleMouseMove);
      window.removeEventListener('touchend', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleMouseMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  if (!isVisible) return null;

  return (
    <div
      className={`absolute bottom-6 right-6 z-50 w-[30vw] md:w-[25vw] lg:w-[20vw] min-w-[150px] max-w-[600px] aspect-[4/3] bg-black rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 ${isDragging ? 'cursor-grabbing' : 'cursor-grab transition-shadow duration-300'}`}
      style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }}
      onMouseDown={handleMouseDown}
      onTouchStart={handleMouseDown}
    >
      <video
        ref={activeVideoRef as React.RefObject<HTMLVideoElement>}
        autoPlay
        playsInline
        muted
        className="w-full h-full object-cover transform scale-x-[-1] pointer-events-none"
      />
      {/* Subtle drag indicator */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 w-8 h-1.5 bg-white/30 rounded-full pointer-events-none backdrop-blur-sm" />
    </div>
  );
};
