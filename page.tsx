"use client";
import { useState, useCallback, useRef, useEffect } from "react";
import { TriageResult, RoomConfig } from "@/lib/types";
import { MOCK_ROOMS, GOD_MODE_DATA, DEMO_LIVE_DATA, DEMO_TRANSCRIPT_TEXT } from "@/lib/constants";
import { useWebSocket } from "@/lib/useWebSocket";
import { useAudioEngine } from "@/lib/useAudioEngine";
import { useGodMode } from "@/lib/useGodMode";
import Dashboard from "@/components/Dashboard";
import SessionView from "@/components/SessionView";
import StatusBar from "@/components/StatusBar";

type ViewMode = "dashboard" | "session";

const LIVE_ROOM_ID = "room_6_bay_1";
const DEMO_ROOM_ID = "room_6_bay_1";

export default function Home() {
  // ── View state ───────────────────────────────────────
  const [currentView, setCurrentView] = useState<ViewMode>("dashboard");
  const [activeRoomId, setActiveRoomId] = useState(LIVE_ROOM_ID);
  const [rooms, setRooms] = useState<RoomConfig[]>(MOCK_ROOMS);

  // ── Session state ────────────────────────────────────
  const [sessionData, setSessionData] = useState<TriageResult | null>(null);
  const [esiLevel, setEsiLevel] = useState(4);
  const [revenueCapture, setRevenueCapture] = useState(0);
  const [isEsiFlashing, setIsEsiFlashing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);

  // ── Demo state ───────────────────────────────────────
  const [demoTranscript, setDemoTranscript] = useState("");
  const [isDemoRecording, setIsDemoRecording] = useState(false);

  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const demoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const demoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Find active room config ──────────────────────────
  const activeRoom = rooms.find((r) => r.pair_id === activeRoomId);
  const clinician = activeRoom?.clinician || "Dr. Smith";
  const patient = activeRoom?.patient || "Jane Doe";

  // ── Handle triage result ─────────────────────────────
  const handleResult = useCallback(
    (data: TriageResult) => {
      setSessionData(data);
      setIsProcessing(false);
      // Update room status
      setRooms((prev) =>
        prev.map((r) =>
          r.pair_id === activeRoomId ? { ...r, status: "complete" as const, data } : r,
        ),
      );
    },
    [activeRoomId],
  );

  const handleProcessing = useCallback(() => {
    setIsProcessing(true);
  }, []);

  // ── Hooks ────────────────────────────────────────────
  const ws = useWebSocket(activeRoomId, clinician, patient, handleResult, handleProcessing);
  const audio = useAudioEngine(ws.sendAudioChunk);

  // God Mode: inject mock data on Ctrl+Shift+F
  const handleGodMode = useCallback(
    (data: TriageResult) => {
      setSessionData(data);
      setIsProcessing(false);
      setCurrentView("session");
      setActiveRoomId(data.pair_id);
      setRooms((prev) =>
        prev.map((r) =>
          r.pair_id === data.pair_id ? { ...r, status: "complete" as const, data } : r,
        ),
      );
      audio.loadDemoAudio();
    },
    [audio],
  );

  const godMode = useGodMode(handleGodMode, ws.disconnect);

  // ── Room selection ───────────────────────────────────
  const handleSelectRoom = useCallback(
    (pairId: string) => {
      setActiveRoomId(pairId);
      const room = rooms.find((r) => r.pair_id === pairId);
      if (room?.data) {
        setSessionData(room.data);
        setEsiLevel(room.esiLevel);
        setRevenueCapture(0);
        if (room.audioUrl) {
          audio.loadAudio(room.audioUrl);
        } else {
          audio.loadDemoAudio();
        }
      } else {
        setSessionData(null);
        setEsiLevel(4);
        setRevenueCapture(0);
      }
      setIsProcessing(false);
      setCurrentView("session");
    },
    [rooms, audio],
  );

  // ── Demo helper: cleanup demo timers ─────────────────
  const cleanupDemo = useCallback(() => {
    if (demoTimerRef.current) {
      clearInterval(demoTimerRef.current);
      demoTimerRef.current = null;
    }
    if (demoTimeoutRef.current) {
      clearTimeout(demoTimeoutRef.current);
      demoTimeoutRef.current = null;
    }
  }, []);

  // ── Recording controls ──────────────────────────────
  const handleStartRecording = useCallback(() => {
    const isDemo = activeRoomId === DEMO_ROOM_ID;

    // Start recording timer (for both real + demo)
    setRecordingDuration(0);
    recordingTimerRef.current = setInterval(() => {
      setRecordingDuration((d) => d + 1);
    }, 1000);

    // Update room status
    setRooms((prev) =>
      prev.map((r) =>
        r.pair_id === activeRoomId ? { ...r, status: "recording" as const } : r,
      ),
    );

    if (isDemo) {
      // ── DEMO MODE: scripted typing → processing → data ──
      setIsDemoRecording(true);
      setDemoTranscript("");

      let charIndex = 0;
      const text = DEMO_TRANSCRIPT_TEXT;

      // Type transcript progressively (~5 seconds)
      demoTimerRef.current = setInterval(() => {
        charIndex += 3;
        if (charIndex >= text.length) {
          setDemoTranscript(text);
          if (demoTimerRef.current) clearInterval(demoTimerRef.current);
          demoTimerRef.current = null;

          // Brief pause then auto-stop → processing → inject data
          demoTimeoutRef.current = setTimeout(() => {
            // Stop recording timer
            if (recordingTimerRef.current) {
              clearInterval(recordingTimerRef.current);
              recordingTimerRef.current = null;
            }
            setIsDemoRecording(false);

            // Set to processing
            setRooms((prev) =>
              prev.map((r) =>
                r.pair_id === DEMO_ROOM_ID ? { ...r, status: "processing" as const } : r,
              ),
            );
            setIsProcessing(true);

            // After 2s processing, inject demo data
            demoTimeoutRef.current = setTimeout(() => {
              setSessionData(DEMO_LIVE_DATA);
              setIsProcessing(false);
              setEsiLevel(4); // Start at ESI 4 — presenter resolves → 2
              setRevenueCapture(0);
              setDemoTranscript("");
              setRooms((prev) =>
                prev.map((r) =>
                  r.pair_id === DEMO_ROOM_ID
                    ? { ...r, status: "complete" as const, data: DEMO_LIVE_DATA }
                    : r,
                ),
              );
              // Load audio for hover-to-play
              audio.loadAudio("/recordings/CAR0003.mp3");
            }, 2000);
          }, 800);
        } else {
          setDemoTranscript(text.slice(0, charIndex));
        }
      }, 25);
    } else {
      // ── REAL MODE: WebSocket + mic ──
      ws.connect();
      audio.startRecording();
    }
  }, [activeRoomId, ws, audio, cleanupDemo]);

  const handleStopRecording = useCallback(() => {
    const isDemo = activeRoomId === DEMO_ROOM_ID;

    // Stop recording timer
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    // Update room status to processing
    setRooms((prev) =>
      prev.map((r) =>
        r.pair_id === activeRoomId ? { ...r, status: "processing" as const } : r,
      ),
    );
    setIsProcessing(true);

    if (isDemo) {
      // Clean up demo timers + inject data immediately
      cleanupDemo();
      setIsDemoRecording(false);

      setTimeout(() => {
        setSessionData(DEMO_LIVE_DATA);
        setIsProcessing(false);
        setEsiLevel(4);
        setRevenueCapture(0);
        setDemoTranscript("");
        setRooms((prev) =>
          prev.map((r) =>
            r.pair_id === DEMO_ROOM_ID
              ? { ...r, status: "complete" as const, data: DEMO_LIVE_DATA }
              : r,
          ),
        );
        audio.loadAudio("/recordings/CAR0003.mp3");
      }, 2000);
    } else {
      audio.stopRecording();
      ws.sendAction("process");
    }
  }, [activeRoomId, audio, ws, cleanupDemo]);

  // ── ESI update on uncertain resolution ───────────────
  const handleResolveUncertain = useCallback((value: string) => {
    if (value === "confirms") {
      setEsiLevel(2);
      setRevenueCapture(1200);
      setIsEsiFlashing(true);
      setTimeout(() => setIsEsiFlashing(false), 2000);
    } else if (value === "denies") {
      setEsiLevel(4);
      setRevenueCapture(0);
    }
  }, []);

  // ── Back to dashboard ────────────────────────────────
  const handleBack = useCallback(() => {
    cleanupDemo();
    setIsDemoRecording(false);
    setDemoTranscript("");
    setCurrentView("dashboard");
    setIsProcessing(false);
  }, [cleanupDemo]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      cleanupDemo();
    };
  }, [cleanupDemo]);

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-950 to-slate-900">
      {/* Subtle grid background */}
      <div
        className="fixed inset-0 pointer-events-none opacity-[0.03]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(148,163,184,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.5) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />

      <div className="relative z-10">
        {currentView === "dashboard" ? (
          <Dashboard
            rooms={rooms}
            liveRoomId={LIVE_ROOM_ID}
            onSelectRoom={handleSelectRoom}
          />
        ) : (
          <SessionView
            data={sessionData}
            esiLevel={esiLevel}
            revenueCapture={revenueCapture}
            isEsiFlashing={isEsiFlashing}
            isRecording={audio.isRecording || isDemoRecording}
            isProcessing={isProcessing}
            audioLevel={audio.audioLevel}
            droppedPackets={audio.droppedPackets}
            recordingDuration={recordingDuration}
            onStartRecording={handleStartRecording}
            onStopRecording={handleStopRecording}
            onResolveUncertain={handleResolveUncertain}
            onBack={handleBack}
            playRange={audio.playRange}
            liveTranscript={demoTranscript}
          />
        )}
      </div>

      <StatusBar wsState={ws.connectionState} godModeActive={godMode.godModeActive} />
    </main>
  );
}
