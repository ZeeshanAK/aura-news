import React, { useState, useEffect, useRef } from 'react';
import {
  Radio,
  Play,
  Pause,
  Square,
  Volume2,
  Clock,
  User,
  Calendar,
  ArrowLeft,
  Check,
  Send,
  Settings,
  Sparkles,
  BookOpen,
  ExternalLink,
  Sun,
  Moon
} from 'lucide-react';
import { getSupabaseClient } from './lib/supabase';

// ==========================================
// TYPES & INTERFACES
// ==========================================

interface BroadcastItem {
  id: string;
  title: string;
  summaryPoints: string[];
  fullText: string;
  slot: 'morning' | 'noon' | 'evening';
  slotLabel: string;
  timeLabel: string;
  dateStr: string;
  dateLabel: string;
  isToday: boolean;
  audioDuration: string;
  audioUrl?: string;
}

interface UserProfile {
  name: string;
  mobile: string;
  telegramChatId?: string;
  morningHour: number; // 6, 7, 8, 9
  noonHour: number;    // 12, 1, 2, 3
  eveningHour: number; // 7, 8, 9, 10
  telegramEnabled: boolean;
  registeredAt: string;
}

// ==========================================
// CORE APPLICATION COMPONENT
// ==========================================

interface SourceItem {
  name: string;
  url: string;
  domain: string;
  articleTitle?: string;
  summary?: string;
}

const getBroadcastSources = (item: BroadcastItem, dbArticles?: Record<string, SourceItem[]>): SourceItem[] => {
  if (dbArticles && dbArticles[item.id] && dbArticles[item.id].length > 0) {
    return dbArticles[item.id];
  }
  return [];
};

const getBroadcastPath = (item: BroadcastItem): string => {
  if (item.isToday) {
    return `/today/${item.slot}`;
  } else if (item.dateStr === '2026-07-18') {
    return `/yesterday/${item.slot}`;
  } else {
    return `/${item.dateStr}/${item.slot}`;
  }
};

const findBroadcastFromPath = (path: string, items: BroadcastItem[]): BroadcastItem | undefined => {
  const parts = path.split('/').filter(Boolean);
  if (parts.length < 2) return undefined;

  const [dayParam, slotParam] = parts;
  const cleanSlot = slotParam.toLowerCase() as 'morning' | 'noon' | 'evening';

  if (dayParam === 'today') {
    return items.find(b => b.isToday && b.slot === cleanSlot);
  } else if (dayParam === 'yesterday') {
    return items.find(b => b.dateStr === '2026-07-18' && b.slot === cleanSlot);
  } else {
    return items.find(b => b.dateStr === dayParam && b.slot === cleanSlot);
  }
};

export default function App() {
  // --- State ---
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return window.location.pathname;
    }
    return '/';
  });

  const navigate = (path: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', path);
      setCurrentPath(path);
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const parts = currentPath.split('/').filter(Boolean);
  const isDetailRoute = parts.length >= 2;
  const activeBroadcast = isDetailRoute ? findBroadcastFromPath(currentPath, broadcasts) : undefined;

  const [selectedBroadcast, setSelectedBroadcast] = useState<BroadcastItem | undefined>(undefined);

  useEffect(() => {
    if (activeBroadcast) {
      setSelectedBroadcast(activeBroadcast);
    }
  }, [activeBroadcast]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);
  }, [currentPath]);

  const [systemTime, setSystemTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => {
      setSystemTime(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [mobileView, setMobileView] = useState<'dashboard' | 'reader'>('dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('broadcast_dark_mode');
      return saved === 'true';
    }
    return false;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('broadcast_dark_mode', String(darkMode));
      if (darkMode) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
  }, [darkMode]);
  
  // Registration Form State
  const [showRegForm, setShowRegForm] = useState(false);
  const [regName, setRegName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regTelegramChatId, setRegTelegramChatId] = useState('');
  const [regBotUsername, setRegBotUsername] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('telegram_bot_username') || 'YourNewsBot';
    }
    return 'YourNewsBot';
  });
  const [regMorningHour, setRegMorningHour] = useState<number>(8); // 8 AM
  const [regNoonHour, setRegNoonHour] = useState<number>(1);      // 1 PM
  const [regEveningHour, setRegEveningHour] = useState<number>(8); // 8 PM
  const [regTelegram, setRegTelegram] = useState(true);

  // Audio Playback State (Web Speech API Synthesis)
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>('');
  const [playerType, setPlayerType] = useState<'tts' | 'file'>('tts');
  
  // Diagnostic Panel State
  const [showPipelineDiag, setShowPipelineDiag] = useState<boolean>(true);

  // Audio Progress Mocking & speech boundary refs
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Supabase Live Database Integration State
  const [dbArticles, setDbArticles] = useState<Record<string, SourceItem[]>>({});

  const fetchBroadcastsFromSupabase = async (showNotification = false) => {
    const client = getSupabaseClient();
    if (!client) return;

    try {
      // 1. Fetch broadcasts table
      const { data: broadcastsData, error: bError } = await client
        .from('broadcasts')
        .select('*')
        .order('created_at', { ascending: false });

      if (bError) throw bError;

      if (broadcastsData && broadcastsData.length > 0) {
        const todayStr = new Date().toISOString().split('T')[0];

        const mapped: BroadcastItem[] = broadcastsData.map((row: any) => {
          let pts: string[] = [];
          if (Array.isArray(row.summary_points)) {
            pts = row.summary_points;
          } else if (typeof row.summary_points === 'string') {
            try {
              pts = JSON.parse(row.summary_points);
            } catch {
              pts = [row.summary_points];
            }
          }

          const dateStr = row.date_str || (row.created_at ? row.created_at.split('T')[0] : todayStr);
          const isToday = dateStr === todayStr || row.published_date === todayStr;

          const slot = (row.slot || 'morning').toLowerCase() as 'morning' | 'noon' | 'evening';
          const slotLabel = row.slot_label || (slot === 'morning' ? 'Morning Broadcast' : slot === 'noon' ? 'Noon Broadcast' : 'Evening Broadcast');
          const timeLabel = row.time_label || (slot === 'morning' ? '08:00 AM' : slot === 'noon' ? '01:00 PM' : '08:00 PM');
          const dateLabel = row.date_label || (isToday ? `Today (${dateStr})` : dateStr);

          return {
            id: String(row.id),
            title: row.title || 'Live AI Broadcast',
            summaryPoints: pts,
            fullText: row.full_text || '',
            slot,
            slotLabel,
            timeLabel,
            dateStr,
            dateLabel,
            isToday,
            audioDuration: row.audio_duration || '5:00',
            audioUrl: row.audio_url || undefined
          };
        });

        setBroadcasts(mapped);
        if (mapped.length > 0) {
          setSelectedBroadcast(mapped[0]);
        }

        // 2. Fetch broadcast_articles table
        const { data: articlesData } = await client
          .from('broadcast_articles')
          .select('*')
          .order('rank', { ascending: true });

        if (articlesData && articlesData.length > 0) {
          const articlesMap: Record<string, SourceItem[]> = {};
          articlesData.forEach((art: any) => {
            const bId = String(art.broadcast_id);
            if (!articlesMap[bId]) {
              articlesMap[bId] = [];
            }
            let domain = art.source || '';
            try {
              if (art.link) {
                domain = new URL(art.link).hostname;
              }
            } catch {}

            articlesMap[bId].push({
              name: art.source || 'AI Feed',
              url: art.link || '#',
              domain: domain || 'news-source.com',
              articleTitle: art.title || '',
              summary: art.summary || ''
            });
          });
          setDbArticles(articlesMap);
        }

        if (showNotification) {
          alert(`✅ Synced with Supabase! Loaded ${mapped.length} live broadcasts.`);
        }
      } else {
        setBroadcasts([]);
        setSelectedBroadcast(undefined);
      }
    } catch (err: any) {
      console.error("Error fetching from Supabase:", err);
    }
  };

  // Load registered user and fetch Supabase broadcasts on mount
  useEffect(() => {
    fetchBroadcastsFromSupabase();

    const saved = localStorage.getItem('broadcast_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setCurrentUser(parsed);
        // Prepopulate registration fields
        setRegName(parsed.name);
        setRegMobile(parsed.mobile);
        setRegTelegramChatId(parsed.telegramChatId || '');
        setRegMorningHour(parsed.morningHour);
        setRegNoonHour(parsed.noonHour);
        setRegEveningHour(parsed.eveningHour);
        setRegTelegram(parsed.telegramEnabled);
      } catch (e) {
        console.error("Error loading user profile", e);
      }
    }

    // Initialize Web Speech Synthesis Voices
    const updateVoices = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const availableVoices = window.speechSynthesis.getVoices();
        // Filter for English voices or just get first 8 for a clean selector
        const englishVoices = availableVoices.filter(v => v.lang.startsWith('en'));
        const list = englishVoices.length > 0 ? englishVoices : availableVoices;
        setVoices(list.slice(0, 10));
        
        // Pick a nice default voice
        if (list.length > 0 && !selectedVoiceName) {
          const naturalVoice = list.find(v => v.name.includes('Google') || v.name.includes('Natural')) || list[0];
          setSelectedVoiceName(naturalVoice.name);
        }
      }
    };

    updateVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }

    // Stop speaking on unmount
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // --- Handlers ---

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regMobile.trim()) {
      alert("Please fill in your name and mobile number.");
      return;
    }

    const profile: UserProfile = {
      name: regName,
      mobile: regMobile,
      telegramChatId: regTelegramChatId,
      morningHour: regMorningHour,
      noonHour: regNoonHour,
      eveningHour: regEveningHour,
      telegramEnabled: regTelegram,
      registeredAt: new Date().toLocaleString()
    };

    localStorage.setItem('broadcast_user', JSON.stringify(profile));
    setCurrentUser(profile);
    setShowRegForm(false);

    // Sync profile to Supabase profiles table if client is connected
    const client = getSupabaseClient();
    if (client) {
      client.from('profiles').upsert({
        name: regName,
        mobile: regMobile,
        telegram_chat_id: regTelegramChatId,
        morning_hour: regMorningHour,
        noon_hour: regNoonHour,
        evening_hour: regEveningHour,
        telegram_enabled: regTelegram
      }).then(({ error }) => {
        if (error) console.error("Error writing profile to Supabase:", error);
      });
    }
  };

  const handleLogout = () => {
    if (confirm("Are you sure you want to log out? This will clear your delivery settings from this device.")) {
      localStorage.removeItem('broadcast_user');
      setCurrentUser(null);
      // Reset form fields
      setRegName('');
      setRegMobile('');
      setRegTelegramChatId('');
      setRegMorningHour(8);
      setRegNoonHour(1);
      setRegEveningHour(8);
      setRegTelegram(true);
    }
  };

  const handleSelectBroadcast = (item: BroadcastItem) => {
    setSelectedBroadcast(item);
    // Stop any active speech synthesis if we change items
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);

    navigate(getBroadcastPath(item));
  };

  // Web Speech synthesis triggers
  const speakBroadcast = (targetBroadcast?: BroadcastItem, forceStart: boolean = false) => {
    const itemToSpeak = targetBroadcast || selectedBroadcast;
    if (!itemToSpeak) return;

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      alert("Web Speech API is not supported in this browser. Showing simulated play state.");
      setIsPlaying(true);
      return;
    }

    const isNewItem = targetBroadcast && targetBroadcast.id !== selectedBroadcast.id;

    if (!isNewItem && !forceStart) {
      if (isPlaying && !isPaused) {
        window.speechSynthesis.pause();
        setIsPaused(true);
        return;
      }

      if (isPaused) {
        window.speechSynthesis.resume();
        setIsPaused(false);
        setIsPlaying(true);
        return;
      }
    }

    window.speechSynthesis.cancel(); // Reset any existing speech

    // Create new utterance
    // Read the title, bullet points, then full narration
    const bulletsReadStr = itemToSpeak.summaryPoints.join(". ");
    const speechText = `${itemToSpeak.title}. Key summaries. ${bulletsReadStr}. Full Report. ${itemToSpeak.fullText}`;
    
    const utterance = new SpeechSynthesisUtterance(speechText);
    utteranceRef.current = utterance;

    // Set voice properties
    const selectedVoice = voices.find(v => v.name === selectedVoiceName);
    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }
    utterance.rate = playbackRate;

    utterance.onend = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };

    utterance.onerror = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };

    setIsPlaying(true);
    setIsPaused(false);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    isPaused && setIsPaused(false);
  };

  // Adjust playback speed on-the-fly
  useEffect(() => {
    if (isPlaying && utteranceRef.current) {
      // Speeches must be cancelled and re-spoken to apply speed in some browsers, 
      // but let's update state rate so any future click inherits it.
    }
  }, [playbackRate]);

  // Group broadcasts by date
  const todayBroadcasts = broadcasts.filter(b => b.isToday);
  
  // Historical groupings: Group past broadcasts by unique dates excluding today
  const historicalDates = Array.from(new Set(broadcasts.filter(b => !b.isToday).map(b => b.dateStr)));
  
  return (
    <div className={`min-h-screen font-sans flex flex-col antialiased transition-colors duration-300 ${
      darkMode ? 'bg-slate-950 text-slate-100 dark' : 'bg-slate-50 text-slate-900'
    }`}>
      {/* HEADER BAR */}
      <header className={`border-b sticky top-0 z-40 transition-colors duration-300 ${
        darkMode ? 'bg-slate-900/90 border-slate-800 text-white backdrop-blur-md' : 'bg-white/95 border-slate-200 text-slate-900 backdrop-blur-md'
      }`} id="main-header">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2 sm:space-x-3">
            <div className="bg-indigo-600 p-2 sm:p-2.5 rounded-xl text-white shadow-md shadow-indigo-100 dark:shadow-none flex items-center justify-center animate-pulse">
              <Radio className="w-5 sm:w-5.5 h-5 sm:h-5.5" />
            </div>
            <div>
              <h1 className={`text-base sm:text-xl font-bold tracking-tight flex items-center gap-1.5 sm:gap-2 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                AURA <span className={`text-[9px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full font-semibold border uppercase tracking-widest shrink-0 ${darkMode ? 'bg-indigo-950/45 text-indigo-300 border-indigo-900' : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}>AI BROADCAST</span>
              </h1>
              <p className={`text-[10px] sm:text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>Your personalized radio brief aggregator</p>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-4 shrink-0">
            <div className={`hidden md:flex items-center space-x-2 text-xs px-3 py-1.5 rounded-lg border ${darkMode ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                System Clock (Local): {systemTime.getFullYear()}-{String(systemTime.getMonth() + 1).padStart(2, '0')}-{String(systemTime.getDate()).padStart(2, '0')} ({systemTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })})
              </span>
            </div>

            {/* Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl border transition-all flex items-center justify-center shrink-0 cursor-pointer ${
                darkMode 
                  ? 'bg-slate-800 hover:bg-slate-700 text-amber-400 border-slate-700' 
                  : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200 hover:text-indigo-600'
              }`}
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500" /> : <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600" />}
            </button>

            {currentUser ? (
              <div className={`flex items-center space-x-2 sm:space-x-3 border rounded-xl py-1 px-2 sm:px-3 pl-2 sm:pl-3 ${darkMode ? 'bg-indigo-950/40 border-indigo-900/60' : 'bg-indigo-50/70 border-indigo-100/80'}`}>
                <div className="text-left hidden sm:block">
                  <p className={`text-xs font-semibold ${darkMode ? 'text-indigo-200' : 'text-slate-800'}`}>Hi, {currentUser.name}</p>
                  <p className={`text-[10px] font-medium ${darkMode ? 'text-indigo-300' : 'text-indigo-700'}`}>Telegram: Active</p>
                </div>
                <button
                  id="btn-user-settings"
                  onClick={() => setShowRegForm(true)}
                  className={`p-1.5 rounded-lg border transition-colors ${darkMode ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700 hover:text-indigo-400' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200 hover:text-indigo-600'}`}
                  title="Update delivery timings"
                >
                  <Settings className="w-4 h-4" />
                </button>
                <button
                  id="btn-logout"
                  onClick={handleLogout}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] sm:text-xs font-medium py-1.5 px-2 sm:px-3 rounded-lg transition-colors shadow-xs"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                id="btn-register"
                onClick={() => setShowRegForm(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm py-1.5 px-2.5 sm:py-2 sm:px-4 rounded-lg sm:rounded-xl transition-all shadow-md shadow-indigo-500/10 flex items-center gap-1.5 sm:gap-2 hover:scale-[1.01] shrink-0"
              >
                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Register Briefings</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* REGISTRATION MODAL / FULL SCREEN OVERLAY */}
      {showRegForm && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto animate-fade-in" id="modal-registration">
          <div className={`rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border animate-slide-up my-8 ${
            darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-100'
          }`}>
            <div className="bg-indigo-600 px-6 py-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">Personalized Delivery Setup</h3>
                <p className="text-indigo-100 text-xs mt-0.5">Define who you are and customize your exact delivery hours</p>
              </div>
              <button
                onClick={() => setShowRegForm(false)}
                className="text-white/80 hover:text-white hover:bg-indigo-700 p-2 rounded-lg transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRegister} className="p-6 space-y-5">
              {/* Profile Details */}
              <div className="space-y-4">
                <h4 className={`text-xs font-semibold uppercase tracking-wider flex items-center gap-2 ${darkMode ? 'text-slate-400' : 'text-slate-400'}`}>
                  <User className="w-3.5 h-3.5 text-indigo-500" /> Basic Subscriber Info
                </h4>
                
                <div>
                  <label className={`block text-xs font-medium mb-1 ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>Subscriber Full Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. John Doe"
                    value={regName}
                    onChange={e => setRegName(e.target.value)}
                    className={`w-full px-3.5 py-2 border rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-sm transition-all ${
                      darkMode ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-600' : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                    }`}
                  />
                </div>

                <div>
                  <label className={`block text-xs font-medium mb-1 ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>Mobile Phone Number (For Telegram Link)</label>
                  <div className="relative">
                    <span className={`absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-semibold border-r pr-2 my-2 ${
                      darkMode ? 'text-slate-500 border-slate-800' : 'text-slate-400 border-slate-200'
                    }`}>+</span>
                    <input
                      type="tel"
                      required
                      placeholder="e.g. 1 555 382 9011"
                      value={regMobile}
                      onChange={e => setRegMobile(e.target.value)}
                      className={`w-full pl-10 pr-3.5 py-2 border rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-sm transition-all ${
                        darkMode ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-600' : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Include country code without the + sign.</p>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className={`block text-xs font-medium ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Telegram Bot Connection
                    </label>
                    <span className="text-[10px] text-indigo-500 font-semibold">1-Click Auto Sync</span>
                  </div>

                  {/* Bot Username Config */}
                  <div className="mb-2">
                    <label className="block text-[10px] text-slate-400 mb-0.5">Your Telegram Bot Username</label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-xs text-slate-400">@</span>
                      <input
                        type="text"
                        placeholder="e.g. MyAINewsBot"
                        value={regBotUsername}
                        onChange={e => {
                          const val = e.target.value.replace('@', '');
                          setRegBotUsername(val);
                          localStorage.setItem('telegram_bot_username', val);
                        }}
                        className={`w-full pl-7 pr-3 py-1.5 border rounded-lg text-xs font-mono ${
                          darkMode ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>

                  {/* 1-Click Deep Link Button */}
                  {regBotUsername && (
                    <a
                      href={`https://t.me/${regBotUsername.replace('@', '')}?start=${regMobile || 'user'}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 px-3 bg-sky-500 hover:bg-sky-600 text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-sm hover:shadow-sky-500/20 mb-2 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>📲 Step 1: Open Bot in Telegram & Tap Start</span>
                    </a>
                  )}

                  {/* Direct Chat ID Field */}
                  <div className="mt-2">
                    <label className={`block text-[11px] font-medium mb-1 ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      Or Enter Numeric Chat ID (Optional / Direct)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 123456789"
                      value={regTelegramChatId}
                      onChange={e => setRegTelegramChatId(e.target.value)}
                      className={`w-full px-3.5 py-2 border rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-sm transition-all ${
                        darkMode ? 'bg-slate-950 border-slate-800 text-white placeholder-slate-600' : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                      }`}
                    />
                  </div>

                  <div className={`mt-2 p-2.5 rounded-xl border text-[11px] space-y-1 ${
                    darkMode ? 'bg-indigo-950/20 border-indigo-900/40 text-indigo-200' : 'bg-indigo-50/60 border-indigo-100 text-indigo-900'
                  }`}>
                    <p className="font-bold flex items-center gap-1">
                      <Send className="w-3 h-3 text-indigo-500" /> How web users connect Telegram:
                    </p>
                    <ul className="list-disc list-inside space-y-0.5 text-[10px] opacity-80">
                      <li><strong>Method 1 (Easiest):</strong> Click the blue button above! It opens Telegram on web/app pre-filled with <code>/start {regMobile || 'mobile'}</code>. Tap <strong>START</strong> in Telegram and the backend automatically links your Chat ID!</li>
                      <li><strong>Method 2:</strong> Send <code>/start {regMobile || 'mobile'}</code> manually to your bot handle above.</li>
                      <li><strong>Method 3:</strong> Message <strong>@userinfobot</strong> on Telegram to get your ID and paste it in the numeric field above.</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* TIMING SELECTION RANGE BLOCK */}
              <div className={`space-y-4 pt-2 border-t ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                <h4 className={`text-xs font-semibold uppercase tracking-wider flex items-center gap-2 ${darkMode ? 'text-slate-400' : 'text-slate-400'}`}>
                  <Clock className="w-3.5 h-3.5 text-indigo-500" /> Custom Delivery Times
                </h4>
                <p className={`text-[11px] leading-relaxed p-2.5 rounded-lg border ${
                  darkMode ? 'bg-slate-950/60 border-slate-850 text-slate-400' : 'bg-slate-50 text-slate-500 border-slate-100'
                }`}>
                  Select your exact hour for delivery inside each timeframe block. Our automated backend scraper cron will compile the broadcast and push to your Telegram chat at this hour.
                </p>

                {/* Morning Hour Selector (Range: 6 - 9 AM) */}
                <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-950/40 border-slate-850' : 'bg-slate-50/50 border-slate-100'}`}>
                  <div className="flex justify-between items-center mb-2">
                    <span className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>Morning Block</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900' : 'bg-indigo-50 text-indigo-600 border-indigo-100'
                    }`}>Range: 6:00 - 9:00 AM</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[6, 7, 8, 9].map((hour) => (
                      <button
                        key={`m-${hour}`}
                        type="button"
                        onClick={() => setRegMorningHour(hour)}
                        className={`py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                          regMorningHour === hour
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : darkMode
                            ? 'bg-slate-900 text-slate-300 border-slate-805 hover:bg-slate-800'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {hour}:00 AM
                      </button>
                    ))}
                  </div>
                </div>

                {/* Noon Hour Selector (Range: 12 - 3 PM) */}
                <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-950/40 border-slate-850' : 'bg-slate-50/50 border-slate-100'}`}>
                  <div className="flex justify-between items-center mb-2">
                    <span className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>Afternoon/Noon Block</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900' : 'bg-indigo-50 text-indigo-600 border-indigo-100'
                    }`}>Range: 12:00 - 3:00 PM</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[12, 1, 2, 3].map((hour) => (
                      <button
                        key={`n-${hour}`}
                        type="button"
                        onClick={() => setRegNoonHour(hour)}
                        className={`py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                          regNoonHour === hour
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : darkMode
                            ? 'bg-slate-900 text-slate-300 border-slate-805 hover:bg-slate-800'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {hour === 12 ? '12:00 PM' : `${hour}:00 PM`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Evening Hour Selector (Range: 7 - 10 PM) */}
                <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-950/40 border-slate-850' : 'bg-slate-50/50 border-slate-100'}`}>
                  <div className="flex justify-between items-center mb-2">
                    <span className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>Evening/Night Block</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900' : 'bg-indigo-50 text-indigo-600 border-indigo-100'
                    }`}>Range: 7:00 - 10:00 PM</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[7, 8, 9, 10].map((hour) => (
                      <button
                        key={`e-${hour}`}
                        type="button"
                        onClick={() => setRegEveningHour(hour)}
                        className={`py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer ${
                          regEveningHour === hour
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : darkMode
                            ? 'bg-slate-900 text-slate-300 border-slate-805 hover:bg-slate-800'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {hour}:00 PM
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Telegram Sync Alert Setup */}
              <div className={`flex items-center space-x-3 p-3.5 rounded-xl border ${
                darkMode ? 'bg-indigo-950/20 border-indigo-900/50' : 'bg-indigo-50/40 border-indigo-100'
              }`}>
                <input
                  type="checkbox"
                  id="telegram_enabled"
                  checked={regTelegram}
                  onChange={e => setRegTelegram(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded-md border-slate-300 focus:ring-indigo-500 cursor-pointer"
                />
                <label htmlFor="telegram_enabled" className={`text-xs leading-tight cursor-pointer ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  <strong className={`block font-semibold ${darkMode ? 'text-white' : 'text-slate-900'}`}>Enable Telegram Audio & Text Dispatch</strong>
                  Push updates as raw speech audio files directly to my chat.
                </label>
              </div>

              {/* Submit Buttons */}
              <div className="flex space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRegForm(false)}
                  className={`flex-1 font-medium text-sm py-2.5 px-4 rounded-xl transition-colors cursor-pointer ${
                    darkMode ? 'bg-slate-800 hover:bg-slate-750 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm py-2.5 px-4 rounded-xl transition-all shadow-md shadow-indigo-100 dark:shadow-none hover:scale-[1.01] cursor-pointer"
                >
                  Save Delivery Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MAIN LAYOUT CONTAINER */}
      <main className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 ${isDetailRoute ? 'block' : 'grid grid-cols-1 lg:grid-cols-12 gap-8'}`}>
        
        {isDetailRoute ? (
          // DEDICATED DETAILS PAGE VIEW
          activeBroadcast ? (
            <div className="max-w-4xl mx-auto w-full py-4 space-y-8 animate-fade-in" id="dedicated-details-page">
              {/* Breadcrumbs / Header Action */}
              <div className="flex justify-between items-center pb-4 border-b border-slate-800/40">
                <button
                  onClick={() => {
                    stopSpeaking();
                    navigate('/');
                  }}
                  className={`flex items-center gap-2 text-xs font-extrabold px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer shadow-sm ${
                    darkMode
                      ? 'bg-slate-900 hover:bg-slate-800 border-slate-800 hover:border-slate-700 text-indigo-300'
                      : 'bg-white hover:bg-slate-100 border-slate-200 hover:border-slate-300 text-indigo-600'
                  }`}
                  id="btn-back-to-dashboard"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Dashboard</span>
                </button>
                <span className={`text-xs font-extrabold px-3.5 py-1.5 rounded-full border uppercase tracking-wider ${
                  activeBroadcast.slot === 'morning'
                    ? darkMode ? 'bg-amber-950/40 text-amber-300 border-amber-900/60' : 'bg-amber-50 text-amber-700 border-amber-100'
                    : activeBroadcast.slot === 'noon'
                    ? darkMode ? 'bg-sky-950/40 text-sky-300 border-sky-900/60' : 'bg-sky-50 text-sky-700 border-sky-100'
                    : darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900/60' : 'bg-indigo-50 text-indigo-700 border-indigo-100'
                }`}>
                  {activeBroadcast.slotLabel} • {activeBroadcast.dateLabel}
                </span>
              </div>

              {/* 1. [1 Line Summary] */}
              <div className="space-y-3" id="detail-section-headline">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                  <span className="text-[10px] font-extrabold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest block">
                    Executive 1-Line Summary
                  </span>
                </div>
                <h1 className={`text-xl sm:text-3xl font-extrabold tracking-tight leading-snug ${
                  darkMode ? 'text-white' : 'text-slate-900'
                }`}>
                  {activeBroadcast.title}
                </h1>
                <div className="flex items-center gap-3 text-xs text-slate-500 font-semibold mt-1">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    Delivered: {activeBroadcast.timeLabel}
                  </span>
                  <span>•</span>
                  <span>Audio brief: {activeBroadcast.audioDuration} mins</span>
                </div>
              </div>

              {/* 2. [Audio Player] */}
              <div className={`rounded-2xl p-6 border ${
                darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'
              }`} id="detail-section-player">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[10px] font-extrabold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest">
                    📻 Broadcast Audio Center
                  </span>
                  <div className={`flex rounded-lg p-1 text-[10px] font-bold ${darkMode ? 'bg-slate-950' : 'bg-slate-200/60'}`}>
                    <button
                      type="button"
                      onClick={() => {
                        stopSpeaking();
                        setPlayerType('tts');
                      }}
                      className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                        playerType === 'tts'
                          ? darkMode
                            ? 'bg-slate-800 text-indigo-300 shadow-xs'
                            : 'bg-white text-indigo-700 shadow-xs'
                          : darkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      🎙️ Live TTS
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopSpeaking();
                        setPlayerType('file');
                      }}
                      className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                        playerType === 'file'
                          ? darkMode
                            ? 'bg-slate-800 text-indigo-300 shadow-xs'
                            : 'bg-white text-indigo-700 shadow-xs'
                          : darkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      🎵 Stored MP3
                    </button>
                  </div>
                </div>

                {playerType === 'tts' ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Volume2 className="w-4.5 h-4.5 text-indigo-500" />
                        <div>
                          <h4 className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                            Dynamic TTS Audio Narrator
                          </h4>
                          <p className="text-[10px] text-slate-500">Synthesizing audio on-the-fly in browser</p>
                        </div>
                      </div>
                      {isPlaying && !isPaused && (
                        <div className="flex items-end gap-1 h-5 px-2">
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-2" style={{ animationDelay: '0.1s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-4.5" style={{ animationDelay: '0.3s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-3" style={{ animationDelay: '0.5s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-4" style={{ animationDelay: '0.2s' }}></div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-4 justify-between bg-slate-950/40 dark:bg-slate-950/30 p-3.5 rounded-xl border border-slate-800/60">
                      <div className="flex items-center gap-3 w-full sm:w-auto">
                        <button
                          onClick={() => speakBroadcast(activeBroadcast)}
                          className={`h-11 px-5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer w-full sm:w-auto justify-center ${
                            isPlaying && !isPaused
                              ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs'
                          }`}
                        >
                          {isPlaying && !isPaused ? (
                            <>
                              <Pause className="w-4 h-4 fill-white" />
                              <span>Pause Briefing</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-4 h-4 fill-white animate-pulse" />
                              <span>{isPaused ? 'Resume Narrator' : 'Start Live Narrator'}</span>
                            </>
                          )}
                        </button>

                        {(isPlaying || isPaused) && (
                          <button
                            onClick={stopSpeaking}
                            className={`h-11 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center cursor-pointer border ${
                              darkMode 
                                ? 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300' 
                                : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                            }`}
                            title="Stop Narrator"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end border-t sm:border-t-0 pt-2.5 sm:pt-0 border-slate-800/45">
                        <span className="text-[10px] font-bold text-slate-500">SPEED multiplier:</span>
                        <div className="flex gap-1 bg-slate-950/60 p-1 rounded-lg border border-slate-800/40">
                          {[1.0, 1.25, 1.5, 2.0].map((rate) => (
                            <button
                              key={rate}
                              onClick={() => setPlaybackRate(rate)}
                              className={`px-2.5 py-1 rounded text-[10px] font-extrabold transition-all cursor-pointer ${
                                playbackRate === rate
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {rate}x
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Volume2 className="w-4.5 h-4.5 text-indigo-500" />
                        <div>
                          <h4 className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                            Stored MP3 Broadcast File
                          </h4>
                          <p className="text-[10px] text-slate-500">Physical audio file compiled & stored on server</p>
                        </div>
                      </div>
                      <span className={`text-[10px] border px-2.5 py-0.5 rounded-full font-mono font-extrabold ${
                        darkMode ? 'bg-emerald-950/20 text-emerald-350 border-emerald-900/50' : 'bg-emerald-50 text-emerald-700 border-emerald-100'
                      }`}>
                        Ready to stream • {activeBroadcast.audioDuration}m
                      </span>
                    </div>

                    <div className="bg-slate-950/40 dark:bg-slate-950/30 p-4 rounded-xl border border-slate-800/40 flex flex-col gap-3">
                      <audio
                        src={activeBroadcast.audioUrl || "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"}
                        controls
                        className="w-full h-10 rounded-xl"
                      />
                      <p className={`text-[10px] leading-normal ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                        This represents the physical audio file compiled by Google TTS or the Python backend, stored on the free tier cloud database bucket, and served straight to the browser.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. [Text Summary] */}
              <div className="space-y-6" id="detail-section-summary">
                <div className="space-y-3">
                  <span className="text-[10px] font-extrabold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest block">
                    📝 Executive Bullet Briefings
                  </span>
                  <div className="grid grid-cols-1 gap-3">
                    {activeBroadcast.summaryPoints.map((point, index) => (
                      <div
                        key={index}
                        className={`flex items-start gap-3 p-4 rounded-xl border transition-colors ${
                          darkMode ? 'bg-slate-900 border-slate-800/80 hover:bg-slate-900/80' : 'bg-slate-50 border-slate-200 hover:bg-white shadow-2xs'
                        }`}
                      >
                        <span className="text-indigo-500 dark:text-indigo-400 font-extrabold text-lg shrink-0 mt-[-2px]">•</span>
                        <p className={`text-xs sm:text-sm leading-relaxed font-semibold ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                          {point}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <span className="text-[10px] font-extrabold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest block">
                    📖 Full Broadcast Narrative Script
                  </span>
                  <div className={`p-5 rounded-2xl border max-h-[350px] overflow-y-auto scrollbar-thin ${
                    darkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-50/50 border-slate-200'
                  }`}>
                    <p className={`text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-semibold ${
                      darkMode ? 'text-slate-300' : 'text-slate-700'
                    }`}>
                      {activeBroadcast.fullText}
                    </p>
                  </div>
                </div>
              </div>

              {/* 4. [List of Sources with Clickable Links] */}
              <div className="space-y-4 pt-2 border-t border-slate-800/40" id="detail-section-sources">
                <span className="text-[10px] font-extrabold text-indigo-500 dark:text-indigo-400 uppercase tracking-widest block">
                  🔗 Original Publisher Sources ({getBroadcastSources(activeBroadcast, dbArticles).length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {getBroadcastSources(activeBroadcast, dbArticles).map((src, index) => (
                    <a
                      key={index}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`p-4 rounded-xl border flex items-center justify-between transition-all group hover:-translate-y-0.5 hover:shadow-md ${
                        darkMode
                          ? 'bg-slate-900 border-slate-800 text-white hover:border-indigo-500 hover:bg-slate-900/80'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-600 hover:bg-white shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                          darkMode ? 'bg-slate-800 text-indigo-300 border border-slate-700' : 'bg-white text-indigo-700 border border-slate-200'
                        }`}>
                          {src.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate group-hover:text-indigo-500 transition-colors">
                            {src.name}
                          </p>
                          {src.articleTitle && (
                            <p className={`text-[11px] font-medium leading-tight my-0.5 line-clamp-1 ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                              {src.articleTitle}
                            </p>
                          )}
                          <p className="text-[9px] text-slate-500 font-mono truncate">
                            {src.domain}
                          </p>
                        </div>
                      </div>
                      <div className={`p-1.5 rounded-lg border ${
                        darkMode ? 'bg-slate-850 border-slate-750 text-slate-450 group-hover:text-indigo-300' : 'bg-slate-100 border-slate-200 text-slate-500 group-hover:text-indigo-600'
                      }`}>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </div>
                    </a>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 leading-normal">
                  Clicking these sources opens their official developer blogs or publication portals directly in a secure new tab.
                </p>
              </div>
            </div>
          ) : (
            <div className="max-w-2xl mx-auto text-center py-16 space-y-6 animate-fade-in" id="not-found-page">
              <div className="text-6xl">📻</div>
              <h1 className={`text-2xl font-extrabold tracking-tight ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                Broadcast Not Found
              </h1>
              <p className={`text-sm ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                This broadcast is either not scheduled yet or not available in the history database. You can simulate it on the dashboard!
              </p>
              <button
                onClick={() => navigate('/')}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold py-3 px-6 rounded-xl shadow-md cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          )
        ) : (
          <>
            {/* LEFT COLUMN: DASHBOARD & HISTORY GRID (7 Cols) */}
            <div className={`lg:col-span-7 space-y-8 ${mobileView === 'dashboard' ? 'block' : 'hidden lg:block'}`} id="dashboard-left">
          
          {/* USER WELCOME & ALERT BANNER */}
          {currentUser ? (
            <div className={`border rounded-2xl p-4 flex items-start space-x-3.5 animate-slide-up ${
              darkMode ? 'bg-emerald-950/20 border-emerald-900/40 text-emerald-300' : 'bg-emerald-50 border-emerald-100 text-emerald-900'
            }`}>
              <div className="bg-emerald-500 text-white p-2 rounded-xl flex items-center justify-center shrink-0">
                <Check className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h4 className={`text-sm font-bold ${darkMode ? 'text-emerald-200' : 'text-emerald-900'}`}>Broadcast Subscription Active</h4>
                <p className={`text-xs mt-1 leading-relaxed ${darkMode ? 'text-emerald-300/90' : 'text-emerald-700'}`}>
                  Welcome back, <strong className="font-semibold">{currentUser.name}</strong>. Your customized briefing times are set. Morning brief delivered at <strong className="font-semibold">{currentUser.morningHour}:00 AM</strong>, Afternoon brief at <strong className="font-semibold">{currentUser.noonHour}:00 PM</strong>, and Evening brief at <strong className="font-semibold">{currentUser.eveningHour}:00 PM</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className={`border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-slide-up ${
              darkMode ? 'bg-indigo-950/20 border-indigo-900/40' : 'bg-indigo-50 border border-indigo-100/80'
            }`}>
              <div className="space-y-1">
                <h4 className={`text-sm font-bold flex items-center gap-1.5 ${darkMode ? 'text-indigo-200' : 'text-indigo-900'}`}>
                  <Sparkles className="w-4.5 h-4.5 text-indigo-400" /> Configure Automated Delivery
                </h4>
                <p className={`text-xs leading-relaxed max-w-lg ${darkMode ? 'text-indigo-300/80' : 'text-indigo-700'}`}>
                  Set up your Name and Mobile Number to unlock custom delivery timings. This links your dashboard to the mock scraper cron to test delivery workflows!
                </p>
              </div>
              <button
                onClick={() => setShowRegForm(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2 px-4 rounded-xl transition-all shrink-0 hover:scale-[1.01] shadow-sm shadow-indigo-950/10 cursor-pointer"
              >
                Configure Delivery Times
              </button>
            </div>
          )}

          {/* SECTION 1: TODAY'S SUMMARIES (MAIN BIG SECTION) */}
          <section className="space-y-4" id="today-summaries">
            <div className="flex justify-between items-center">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-ping"></span>
                <h2 className={`text-lg font-extrabold tracking-tight ${darkMode ? 'text-white' : 'text-slate-900'}`}>Today's AI Broadcasts</h2>
              </div>
              <span className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                darkMode ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-500'
              }`}>
                {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
              </span>
            </div>

            {/* THREE LARGE ITEMS GRID FOR TODAY */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {['morning', 'noon', 'evening'].map((slotStr) => {
                const match = todayBroadcasts.find(b => b.slot === slotStr);
                const isSelected = selectedBroadcast?.id === match?.id;
                
                // Delivery hour text based on configurations
                let deliverHour = '';
                if (currentUser) {
                  if (slotStr === 'morning') deliverHour = `${currentUser.morningHour}:00 AM`;
                  else if (slotStr === 'noon') deliverHour = `${currentUser.noonHour}:00 PM`;
                  else deliverHour = `${currentUser.eveningHour}:00 PM`;
                } else {
                  if (slotStr === 'morning') deliverHour = '08:00 AM';
                  else if (slotStr === 'noon') deliverHour = '01:00 PM';
                  else deliverHour = '08:00 PM';
                }

                if (!match) {
                  let catchyTitle = '';
                  let catchyPhrase = '';
                  let slotColorClasses = '';
                  
                  if (slotStr === 'morning') {
                    catchyTitle = '☕ Brewing Morning News...';
                    catchyPhrase = 'Roasting fresh RSS feeds for your morning briefing.';
                    slotColorClasses = darkMode ? 'bg-amber-950/40 text-amber-300 border-amber-900/60' : 'bg-amber-50 text-amber-700 border-amber-100';
                  } else if (slotStr === 'noon') {
                    catchyTitle = '🍲 Cooking Midday Digest...';
                    catchyPhrase = 'Simmering today\'s top tech breakthroughs over high compute.';
                    slotColorClasses = darkMode ? 'bg-sky-950/40 text-sky-300 border-sky-900/60' : 'bg-sky-50 text-sky-700 border-sky-100';
                  } else {
                    catchyTitle = '🍸 Mixing Evening Roundup...';
                    catchyPhrase = 'Stirring public affairs and market updates into a crisp summary.';
                    slotColorClasses = darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900/60' : 'bg-indigo-50 text-indigo-700 border-indigo-100';
                  }

                  return (
                    <div 
                      key={`empty-${slotStr}`}
                      className={`rounded-xl p-5 border border-dashed transition-all flex flex-col justify-between h-[230px] hover:shadow-md ${
                        darkMode 
                          ? 'bg-slate-900/40 border-slate-800 text-slate-400 hover:border-slate-700' 
                          : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex justify-between items-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider ${slotColorClasses}`}>
                            {slotStr === 'morning' ? 'Morning Slot' : slotStr === 'noon' ? 'Noon Slot' : 'Evening Slot'}
                          </span>
                          <span className={`text-[10px] font-medium flex items-center gap-1 ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            <Clock className="w-3 h-3 text-slate-450 animate-pulse" />
                            {deliverHour}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h4 className={`text-sm font-bold tracking-tight ${darkMode ? 'text-slate-300' : 'text-slate-800'}`}>
                            {catchyTitle}
                          </h4>
                          <p className={`text-xs leading-relaxed ${darkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                            {catchyPhrase}
                          </p>
                        </div>
                      </div>

                      <div className={`pt-3 border-t border-dashed flex flex-col gap-1 ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-mono text-indigo-500 dark:text-indigo-400 font-semibold flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping"></span>
                            Aura Aggregator Idle
                          </span>
                          <span className={darkMode ? 'text-slate-600' : 'text-slate-400'}>
                            Run simulator to fill slot!
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={match.id}
                    id={`card-${match.id}`}
                    onClick={() => {
                      handleSelectBroadcast(match);
                    }}
                    className={`rounded-xl p-5 border cursor-pointer transition-all flex flex-col justify-between h-[230px] hover:shadow-md hover:-translate-y-0.5 ${
                      isSelected 
                        ? 'border-indigo-600 ring-2 ring-indigo-100/40 dark:ring-indigo-950/60 ' + (darkMode ? 'bg-slate-900/90' : 'bg-white')
                        : darkMode 
                        ? 'bg-slate-900 border-slate-800 hover:border-slate-700 text-white'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex justify-between items-center">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                          slotStr === 'morning' 
                            ? (darkMode ? 'bg-amber-950/40 text-amber-300 border-amber-900/60' : 'bg-amber-50 text-amber-700 border-amber-100')
                            : slotStr === 'noon'
                            ? (darkMode ? 'bg-sky-950/40 text-sky-300 border-sky-900/60' : 'bg-sky-50 text-sky-700 border-sky-100')
                            : (darkMode ? 'bg-indigo-950/40 text-indigo-300 border-indigo-900/60' : 'bg-indigo-50 text-indigo-700 border-indigo-100')
                        }`}>
                          {match.slotLabel}
                        </span>
                        <span className={`text-[10px] font-medium flex items-center gap-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          <Clock className="w-3 h-3 text-slate-450" />
                          {deliverHour}
                        </span>
                      </div>

                      <h3 className={`text-sm font-bold line-clamp-3 leading-snug ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                        {match.title}
                      </h3>
                    </div>

                    <div className={`pt-3 border-t flex items-center justify-between text-xs font-semibold ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                      <span className={`flex items-center gap-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                        <Volume2 className="w-3.5 h-3.5 text-slate-450" /> {match.audioDuration} mins
                      </span>
                      <span className={`flex items-center gap-1 ${isSelected ? 'text-indigo-400 font-bold' : darkMode ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-600'}`}>
                        Read & Listen →
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION 2: PAST 3 DAYS SUMMARIES */}
          <section className="space-y-4" id="past-summaries">
            <h2 className={`text-lg font-extrabold tracking-tight ${darkMode ? 'text-white' : 'text-slate-900'}`}>Historical Archives (Past 3 Days)</h2>
            
            <div className="space-y-4">
              {historicalDates.map((dateString) => {
                const dayBroadcasts = broadcasts.filter(b => b.dateStr === dateString);
                if (dayBroadcasts.length === 0) return null;
                const formattedDate = dayBroadcasts[0].dateLabel;

                return (
                  <div key={dateString} className={`rounded-2xl p-5 border space-y-4 shadow-xs ${
                    darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  }`} id={`archive-${dateString}`}>
                    <div className={`flex justify-between items-center pb-2.5 border-b ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                      <span className={`text-xs font-bold flex items-center gap-2 ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                        <Calendar className="w-4 h-4 text-slate-400" />
                        {formattedDate}
                      </span>
                      <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold ${
                        darkMode ? 'bg-slate-850 text-slate-300' : 'bg-slate-100 text-slate-600'
                      }`}>
                        3 Slots Delivered
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {['morning', 'noon', 'evening'].map((slotStr) => {
                        const match = dayBroadcasts.find(b => b.slot === slotStr);
                        if (!match) return null;
                        const isSelected = selectedBroadcast?.id === match.id;

                        return (
                          <div
                            key={match.id}
                            onClick={() => handleSelectBroadcast(match)}
                            className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex flex-col justify-between h-[115px] ${
                              isSelected
                                ? 'border-indigo-600 bg-indigo-500/10 ring-1 ring-indigo-500/20'
                                : darkMode
                                ? 'border-slate-800 bg-slate-950/40 hover:border-slate-700 hover:bg-slate-950'
                                : 'border-slate-100 bg-slate-50/50 hover:border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <span className={`text-[9px] font-bold uppercase tracking-widest block ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                {slotStr}
                              </span>
                              <h4 className={`text-xs font-bold line-clamp-2 leading-snug ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                                {match.title}
                              </h4>
                            </div>

                            <span className={`text-[10px] font-semibold mt-1 inline-block ${darkMode ? 'text-indigo-400' : 'text-indigo-600'}`}>
                              Listen ({match.audioDuration})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

        </div>

        {/* RIGHT COLUMN: DETAIL READER & CODE RESOURCE GUIDE (5 Cols) */}
        <div className={`lg:col-span-5 space-y-8 ${mobileView === 'reader' ? 'block' : 'hidden lg:block'}`} id="dashboard-right">
          
          {/* DETAILED BROADCAST ITEM READER WITH SYNTHESIZER */}
          {!selectedBroadcast ? (
            <section className={`rounded-2xl border p-8 text-center space-y-3 shadow-xs ${
              darkMode ? 'bg-slate-900 border-slate-800 text-slate-400' : 'bg-white border-slate-200 text-slate-500'
            }`} id="broadcast-reader">
              <BookOpen className="w-10 h-10 mx-auto text-indigo-500/60" />
              <h3 className={`text-base font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                No Broadcast Selected
              </h3>
              <p className="text-xs max-w-sm mx-auto text-slate-400 leading-relaxed">
                Your Supabase database is currently empty. Run the Cron-Agent Simulator on the left or trigger your scraper to populate live AI news broadcasts.
              </p>
            </section>
          ) : (
            <section className={`rounded-2xl border overflow-hidden shadow-xs ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`} id="broadcast-reader">
              
              {/* Header Banner */}
            <div className={`px-5 py-4 text-white flex justify-between items-center ${
              darkMode ? 'bg-slate-950' : 'bg-slate-900'
            }`}>
              <div className="flex items-center space-x-2.5">
                {/* Mobile Back Button */}
                <button
                  type="button"
                  onClick={() => setMobileView('dashboard')}
                  className={`lg:hidden mr-3 p-2 rounded-xl text-white transition-all flex items-center gap-1.5 text-xs font-extrabold border shadow-sm shrink-0 cursor-pointer ${
                    darkMode ? 'bg-slate-900 hover:bg-slate-850 border-slate-800 hover:border-slate-700' : 'bg-slate-800 hover:bg-slate-750 border-slate-700 hover:border-slate-600'
                  }`}
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Dashboard</span>
                </button>
                <div className={`p-1.5 rounded-lg border hidden sm:block ${
                  darkMode ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                }`}>
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">Broadcast Reader</h3>
                  <p className="text-[10px] text-slate-500 font-semibold mt-0.5">{selectedBroadcast.dateLabel}</p>
                </div>
              </div>
              <span className="bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider">
                {selectedBroadcast.slotLabel}
              </span>
            </div>

            {/* Reader Content Body */}
            <div className="p-5 space-y-6">
              
              {/* Broadcast Headline Title */}
              <div className="space-y-2">
                <h2 className={`text-base font-extrabold leading-snug ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                  {selectedBroadcast.title}
                </h2>
                <div className={`flex items-center space-x-3 text-xs ${darkMode ? 'text-slate-450' : 'text-slate-500'}`}>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    Delivered: {selectedBroadcast.timeLabel}
                  </span>
                  <span>•</span>
                  <span>Audio brief: {selectedBroadcast.audioDuration} mins</span>
                </div>
              </div>

              {/* INTEGRATED AUDIO PLAYER (SPEECH SYNTHESIS ENGINE & MP3 FILE PLAYER) */}
              <div className={`rounded-2xl p-4.5 space-y-4 border ${
                darkMode ? 'bg-slate-950 border-slate-850' : 'bg-slate-50 border-slate-200'
              }`} id="audio-panel">
                
                {/* Switch Player Type */}
                <div className={`flex rounded-lg p-1 text-xs ${darkMode ? 'bg-slate-900' : 'bg-slate-200/60'}`}>
                  <button
                    type="button"
                    onClick={() => {
                      stopSpeaking();
                      setPlayerType('tts');
                    }}
                    className={`flex-1 py-1.5 text-center font-bold rounded-md transition-all cursor-pointer ${
                      playerType === 'tts'
                        ? darkMode
                          ? 'bg-slate-800 text-indigo-300 shadow-xs'
                          : 'bg-white text-indigo-700 shadow-xs'
                        : darkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    🎙️ Live TTS Narrator
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopSpeaking();
                      setPlayerType('file');
                    }}
                    className={`flex-1 py-1.5 text-center font-bold rounded-md transition-all cursor-pointer ${
                      playerType === 'file'
                        ? darkMode
                          ? 'bg-slate-800 text-indigo-300 shadow-xs'
                          : 'bg-white text-indigo-700 shadow-xs'
                        : darkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    🎵 Stored MP3 File
                  </button>
                </div>

                {playerType === 'tts' ? (
                  <div className="space-y-4">
                    {/* Visual EQ Audio Waves when playing */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Volume2 className="w-4 h-4 text-indigo-500" />
                        <span className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>Dynamic TTS Audio Narrator</span>
                      </div>
                      {isPlaying && !isPaused && (
                        <div className="flex items-end space-x-0.75 h-4.5">
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-2" style={{ animationDelay: '0.1s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-4.5" style={{ animationDelay: '0.3s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-3" style={{ animationDelay: '0.5s' }}></div>
                          <div className="w-1 bg-indigo-500 rounded-full animate-bounce h-4" style={{ animationDelay: '0.2s' }}></div>
                        </div>
                      )}
                    </div>

                    {/* Main Player Buttons */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() => speakBroadcast()}
                          className={`h-11 px-5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                            isPlaying && !isPaused
                              ? 'bg-amber-600 hover:bg-amber-700 text-white'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                          }`}
                        >
                          {isPlaying && !isPaused ? (
                            <>
                              <Pause className="w-4 h-4 fill-white animate-pulse" />
                              <span>Pause Audio</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-4 h-4 fill-white" />
                              <span>Play Audio Brief</span>
                            </>
                          )}
                        </button>

                        {(isPlaying || isPaused) && (
                          <button
                            onClick={stopSpeaking}
                            className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                              darkMode ? 'bg-slate-800 hover:bg-slate-750 text-slate-300' : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                            }`}
                            title="Stop Audio"
                          >
                            <Square className={`w-4 h-4 ${darkMode ? 'fill-slate-300' : 'fill-slate-700'}`} />
                          </button>
                        )}
                      </div>

                      {/* Playback rate controls */}
                      <div className={`flex items-center space-x-1 p-1 rounded-lg border ${
                        darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                      }`}>
                        {[1.0, 1.25, 1.5].map((rate) => (
                          <button
                            key={rate}
                            onClick={() => setPlaybackRate(rate)}
                            className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                              playbackRate === rate
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : darkMode
                                ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {rate}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Voice Selection Selector if populated */}
                    {voices.length > 0 && (
                      <div className="space-y-1">
                        <label className="block text-[9px] font-semibold text-slate-450 uppercase tracking-wider">Accent Voice Profile</label>
                        <select
                          value={selectedVoiceName}
                          onChange={e => setSelectedVoiceName(e.target.value)}
                          className={`w-full rounded-lg px-2 py-1 text-[11px] font-medium focus:outline-hidden border ${
                            darkMode ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {voices.map(v => (
                            <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Volume2 className="w-4 h-4 text-indigo-500" />
                        <span className={`text-xs font-bold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>Stored MP3 Broadcast File</span>
                      </div>
                      <span className={`text-[10px] border px-2 py-0.5 rounded font-mono font-bold ${
                        darkMode ? 'bg-emerald-950/20 text-emerald-350 border-emerald-900/50' : 'bg-emerald-50 text-emerald-700 border-emerald-100'
                      }`}>
                        Ready to play
                      </span>
                    </div>

                    {/* Native Audio Tag with clean inline styling */}
                    <audio
                      src="https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"
                      controls
                      className="w-full h-10 rounded-xl"
                    />
                    
                    <p className={`text-[10px] leading-normal ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                      This represents the physical audio file compiled by Google TTS or the Python backend, stored on the free tier cloud database bucket, and served straight to the browser.
                    </p>
                  </div>
                )}
              </div>

              {/* AGGREGATED PIPELINE DIAGNOSTIC UTILITY (Only shown when viewing an aggregated daily brief) */}
              {selectedBroadcast.id.includes('aggregated') && (
                <div className={`rounded-2xl p-4.5 border ${
                  darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                } space-y-4`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="w-4 h-4 text-indigo-500 animate-pulse" />
                      <h4 className={`text-xs font-bold uppercase tracking-wider ${darkMode ? 'text-white' : 'text-slate-800'}`}>
                        20-Feed Ingest Diagnostics
                      </h4>
                    </div>
                    <button
                      onClick={() => setShowPipelineDiag(!showPipelineDiag)}
                      className={`text-[10px] font-bold px-2 py-1 rounded transition-colors ${
                        darkMode 
                          ? 'bg-slate-800 hover:bg-slate-700 text-indigo-300' 
                          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
                      }`}
                    >
                      {showPipelineDiag ? 'Collapse Details' : 'Expand Details'}
                    </button>
                  </div>

                  {showPipelineDiag && (
                    <div className="space-y-4 animate-fadeIn">
                      <div className="space-y-1.5">
                        <span className={`text-[10px] font-semibold uppercase tracking-wider ${darkMode ? 'text-slate-450' : 'text-slate-500'}`}>
                          Active Scraping Nodes (20 registered)
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[9px] font-mono">
                          {[
                            "TechCrunch AI", "Wired AI", "VentureBeat AI", "MIT Tech Review",
                            "OpenAI Blog", "DeepMind Blog", "Microsoft Research", "Meta AI Blog",
                            "The Verge Tech", "Bloomberg Tech", "MarkTechPost AI", "KDnuggets AI",
                            "Towards Data Science", "Unite.AI News", "Inside AI", "AWS ML Blog",
                            "AI Weekly RSS", "InfoQ AI & ML", "Nvidia Blog AI", "AI Trends RSS"
                          ].map((feed, i) => (
                            <div key={i} className={`flex items-center space-x-1.5 px-2 py-1 rounded border ${
                              darkMode ? 'bg-slate-950/80 border-slate-850 text-slate-300' : 'bg-slate-50 border-slate-100 text-slate-700'
                            }`}>
                              <span className="relative flex h-1.5 w-1.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                              </span>
                              <span className="truncate">{feed}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
                          <span className={darkMode ? 'text-slate-450' : 'text-slate-500'}>Semantic De-duplication & Weighting Log</span>
                          <span className="text-indigo-500 font-bold">Pipeline Action</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[10px] font-medium border-collapse">
                            <thead>
                              <tr className={`border-b ${darkMode ? 'border-slate-800' : 'border-slate-200'} text-[9px] text-slate-400`}>
                                <th className="pb-1.5 font-bold">Scraped Article Headline</th>
                                <th className="pb-1.5 font-bold text-center px-2">Weight</th>
                                <th className="pb-1.5 font-bold text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-850">
                              {[
                                {
                                  title: "Anthropic rolls out Claude 4.5 flagships",
                                  source: "TechCrunch / Wired / VentureBeat",
                                  weight: "9.8",
                                  weightLabel: "Core News",
                                  action: "✅ Summarized & Synthesized",
                                  color: "text-emerald-500 dark:text-emerald-400"
                                },
                                {
                                  title: "Nvidia speeds up next-gen Rubin GPU release",
                                  source: "MIT Tech Review / Bloomberg Tech",
                                  weight: "9.5",
                                  weightLabel: "Infrastructure Breakthrough",
                                  action: "✅ Summarized & Synthesized",
                                  color: "text-emerald-500 dark:text-emerald-400"
                                },
                                {
                                  title: "FTC opens antitrust inquiries into cloud alliances",
                                  source: "The Verge / NYTimes / Reuters",
                                  weight: "9.2",
                                  weightLabel: "Regulatory Watershed",
                                  action: "✅ Summarized & Synthesized",
                                  color: "text-emerald-500 dark:text-emerald-400"
                                },
                                {
                                  title: "10 AI Chrome Extensions for productivity",
                                  source: "AI Trends / Blogspot",
                                  weight: "2.3",
                                  weightLabel: "Low-Signal PR Fluff",
                                  action: "❌ Noise Filtered Out",
                                  color: "text-rose-500"
                                },
                                {
                                  title: "Local coffee shop implements simple prompt menu helper",
                                  source: "Inside AI",
                                  weight: "1.8",
                                  weightLabel: "Local Feature Fluff",
                                  action: "❌ Noise Filtered Out",
                                  color: "text-rose-500"
                                },
                                {
                                  title: "Startup raises minor $1.2M seed for AI fitness coach",
                                  source: "VentureBeat",
                                  weight: "4.5",
                                  weightLabel: "Secondary Funding News",
                                  action: "❌ Under 7.0 Weight Threshold",
                                  color: "text-amber-500"
                                }
                              ].map((item, idx) => (
                                <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-950/20">
                                  <td className="py-2 pr-2">
                                    <p className={`font-semibold ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>{item.title}</p>
                                    <p className="text-[9px] text-slate-450 font-mono">Sources: {item.source}</p>
                                  </td>
                                  <td className="py-2 text-center px-2">
                                    <span className={`font-bold font-mono px-1.5 py-0.5 rounded text-[9px] ${
                                      parseFloat(item.weight) >= 7.0
                                        ? darkMode ? 'bg-indigo-950/45 text-indigo-300' : 'bg-indigo-50 text-indigo-700'
                                        : darkMode ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'
                                    }`}>
                                      {item.weight}
                                    </span>
                                  </td>
                                  <td className={`py-2 text-right font-semibold font-mono ${item.color}`}>
                                    {item.action}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* THREE BULLET POINTS SUMMARIES */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Executive Bullet Briefings</h4>
                <div className="space-y-2">
                  {selectedBroadcast.summaryPoints.map((point, index) => (
                    <div key={index} className={`flex items-start space-x-2 p-3 rounded-xl border ${
                      darkMode ? 'bg-slate-950 border-slate-850' : 'bg-slate-50 border-slate-100'
                    }`}>
                      <span className="text-indigo-500 font-bold text-xs shrink-0 mt-0.5">•</span>
                      <p className={`text-xs leading-relaxed font-medium ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>{point}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* FULL NARRATIVE REPORT TEXT */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Full Broadcast Narrative Script</h4>
                <div className={`p-4 rounded-xl border max-h-[220px] overflow-y-auto ${
                  darkMode ? 'bg-slate-950/40 border-slate-850' : 'bg-slate-50/50 border-slate-150'
                }`}>
                  <p className={`text-xs leading-relaxed whitespace-pre-wrap font-medium ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {selectedBroadcast.fullText}
                  </p>
                </div>
              </div>

            </div>
          </section>
          )}
        </div>
          </>
        )}

      </main>

      {/* FOOTER METRICS */}
      <footer className="bg-slate-900 border-t border-slate-800 py-8 text-slate-400 mt-auto text-xs" id="main-footer">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center space-x-2">
            <Radio className="w-4 h-4 text-indigo-400" />
            <span className="font-bold text-white tracking-wide">AURA AI BROADCAST PLATFORM</span>
            <span>|</span>
            <span>Vite SPA Prototype v1.0.0</span>
          </div>

          <div className="flex space-x-6">
            <span className="hover:text-white transition-colors">Client: React + Tailwind CSS</span>
            <span className="hover:text-white transition-colors">Backend: Python + FastAPI</span>
            <span className="hover:text-white transition-colors">Database: Supabase PostgreSQL</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
