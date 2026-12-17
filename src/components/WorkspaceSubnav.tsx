import React, { useState } from 'react';
import { Activity, Check, HelpCircle, MessageSquareHeart, Mic, RefreshCw, Users, Video } from 'lucide-react';
import { AppPage, InferenceHealth, RoomParticipant } from '../types/communication';

interface WorkspaceSubnavProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
  roomId: string;
  onRoomChange: (roomId: string) => void;
  socketConnected: boolean;
  participants: RoomParticipant[];
  inferenceHealth: InferenceHealth;
  checkingHealth: boolean;
  onRefreshHealth: () => void;
}

const WORKSPACE_TABS: Array<{ page: AppPage; label: string; icon: React.ReactNode }> = [
  { page: 'patient', label: 'Patient Hub', icon: <Users className="w-4 h-4" /> },
  { page: 'recognize', label: 'Live Recognition', icon: <Video className="w-4 h-4" /> },
  { page: 'doctor', label: 'Doctor Hub', icon: <Activity className="w-4 h-4" /> },
  { page: 'speech', label: 'Speech-to-Text', icon: <Mic className="w-4 h-4" /> },
  { page: 'assistant', label: 'Assistant', icon: <MessageSquareHeart className="w-4 h-4" /> },
  { page: 'help', label: 'Help & Access', icon: <HelpCircle className="w-4 h-4" /> },
];

export const WorkspaceSubnav: React.FC<WorkspaceSubnavProps> = ({
  currentPage,
  onNavigate,
  roomId,
  onRoomChange,
  socketConnected,
  participants,
  inferenceHealth,
  checkingHealth,
  onRefreshHealth,
}) => {
  const [editingRoom, setEditingRoom] = useState(false);
  const [draftRoom, setDraftRoom] = useState(roomId);

  const commitRoom = (e: React.FormEvent) => {
    e.preventDefault();
    onRoomChange(draftRoom);
    setEditingRoom(false);
  };

  return (
    <div className="bg-slate-50 border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {WORKSPACE_TABS.map((tab) => {
            const active = currentPage === tab.page;
            return (
              <button
                key={tab.page}
                type="button"
                onClick={() => onNavigate(tab.page)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[36px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-blue-700 border border-slate-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {editingRoom ? (
            <form onSubmit={commitRoom} className="flex items-center gap-1.5">
              <label htmlFor="room-input" className="sr-only">
                Consultation Room Code
              </label>
              <input
                id="room-input"
                type="text"
                value={draftRoom}
                onChange={(e) => setDraftRoom(e.target.value.toUpperCase())}
                className="w-28 px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-2 focus:outline-blue-600"
                placeholder="WARD-104"
              />
              <button
                type="submit"
                aria-label="Save consultation room"
                className="p-1.5 bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftRoom(roomId);
                setEditingRoom(true);
              }}
              className="font-mono text-xs text-slate-700 hover:text-blue-700 underline decoration-slate-300 underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Room {roomId}
            </button>
          )}

          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>

          <span className="whitespace-nowrap tabular-nums">
            {socketConnected
              ? `Bridge Connected (${participants.length} active)`
              : 'Bridge Reconnecting'}
          </span>

          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>

          <button
            type="button"
            onClick={onRefreshHealth}
            className="inline-flex items-center gap-1.5 text-xs font-medium hover:text-blue-700 whitespace-nowrap cursor-pointer"
            title={inferenceHealth.error || 'Refresh PyTorch model server status'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>
              {inferenceHealth.model_loaded
                ? 'PyTorch Model Ready'
                : inferenceHealth.reachable
                  ? 'Checkpoint Missing'
                  : 'Inference Server Offline'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
