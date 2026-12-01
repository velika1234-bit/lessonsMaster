import { QRCodeSVG } from 'qrcode.react';
import { GoogleGenAI } from "@google/genai";
import { nanoid } from 'nanoid';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Plus, 
  Play, 
  Edit2, 
  Eraser,
  Trash2, 
  ChevronRight, 
  ChevronLeft, 
  ChevronUp,
  ChevronDown,
  Users, 
  Layout, 
  Type, 
  CheckSquare, 
  LogOut,
  Send,
  Loader2,
  Image as ImageIcon,
  Video,
  CheckCircle2,
  Eye,
  Undo2,
  AlertTriangle,
  ListChecks,
  Move,
  X,
  Download,
  BarChart3,
  Award,
  Monitor,
  MapPin,
  MessageSquare,
  Palette,
  Zap,
  FileText,
  ArrowLeft,
  BookOpen,
  Copy,
  Search,
  Share2,
  Save,
  Settings,
  XCircle,
  Trophy,
  Link as LinkIcon,
  Shield,
  ShieldCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  BrowserRouter as Router, 
  Routes, 
  Route, 
  useNavigate, 
  useParams,
  useSearchParams,
  Link
} from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Button } from './components/ui/Button';
import { Card } from './components/ui/Card';
import { ReportsList } from './components/dashboard/ReportsList';
import { PresentationsList } from './components/dashboard/PresentationsList';
import { Auth } from './components/auth/Auth';
import type { Presentation, Slide, SlideType, User } from './types/app';
import { auth, db } from './lib/firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { 
  doc, 
  getDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot,
  orderBy,
  serverTimestamp,
  increment
} from 'firebase/firestore';

const getFirebaseIdToken = async (): Promise<string> => {
  if (!auth) throw new Error("Firebase authentication is not configured.");

  let currentUser = auth.currentUser;
  if (!currentUser) {
    currentUser = await new Promise<any>((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(auth, (user) => {
        unsubscribe();
        resolve(user);
      }, reject);
    });
  }
  if (!currentUser) throw new Error("Please sign in again.");
  return currentUser.getIdToken();
};

const apiFetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await getFirebaseIdToken()}`);
  return fetch(input, { ...init, headers });
};

// --- Helpers ---
const getAvatarUrl = (seed: string) => `https://robohash.org/${seed}?set=set4&bgset=bg1`;

const getYouTubeEmbedUrl = (url: string) => {
  if (!url) return "";
  let videoId = "";
  try {
    if (url.includes("youtube.com/watch")) {
      const urlObj = new URL(url);
      videoId = urlObj.searchParams.get("v") || "";
    } else if (url.includes("youtu.be/")) {
      videoId = url.split("youtu.be/")[1].split(/[?#]/)[0];
    } else if (url.includes("youtube.com/embed/")) {
      videoId = url.split("youtube.com/embed/")[1].split(/[?#]/)[0];
    } else if (url.includes("youtube.com/shorts/")) {
      videoId = url.split("youtube.com/shorts/")[1].split(/[?#]/)[0];
    }
  } catch (e) {
    console.error("Invalid URL", e);
  }
  return videoId ? `https://www.youtube.com/embed/${videoId}` : url;
};

const parseWhiteboardSubmission = (response: any): { drawingDataUrl: string; backgroundUrl?: string } | null => {
  if (typeof response === 'string' && response.startsWith('data:image/')) {
    return { drawingDataUrl: response };
  }

  if (response && typeof response === 'object' && typeof response.drawingDataUrl === 'string' && response.drawingDataUrl.startsWith('data:image/')) {
    return {
      drawingDataUrl: response.drawingDataUrl,
      backgroundUrl: typeof response.backgroundUrl === 'string' ? response.backgroundUrl : undefined
    };
  }

  return null;
};

const RISK_THRESHOLDS = {
  lowActivityRate: 0.5,
  lowAccuracyRate: 0.5,
  lowScore: 3,
} as const;

const formatReportDate = (value: any) => {
  if (!value) return '...';
  const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? '...' : date.toLocaleString('bg-BG');
};

const getRiskSignals = (metrics: { activityRate: number; accuracyRate: number; score: number }) => {
  const signals: string[] = [];
  if (metrics.activityRate < RISK_THRESHOLDS.lowActivityRate) signals.push('ниска активност');
  if (metrics.accuracyRate < RISK_THRESHOLDS.lowAccuracyRate) signals.push('ниска точност');
  if (metrics.score < RISK_THRESHOLDS.lowScore) signals.push('нисък резултат');
  return signals;
};

const isTrackableSlideForRisk = (slide: any) => {
  if (!slide) return false;
  if (['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(slide.type)) return true;
  if (slide.type === 'open-question' && String(slide.content?.expectedAnswer || '').trim()) return true;
  return false;
};

// --- Types ---

// --- Global API Key Management ---
let globalGeminiApiKey = (typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : '') || '';

const fetchConfig = async () => {
  try {
    const res = await fetch('/api/config');
    const data = await res.json();
    if (data.geminiApiKey) {
      globalGeminiApiKey = data.geminiApiKey;
    }
  } catch (err) {
    console.error("Failed to fetch config:", err);
  }
};

fetchConfig();

const getAIInstance = () => {
  const key = globalGeminiApiKey || (typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : '') || (typeof process !== 'undefined' ? process.env.API_KEY : '');
  if (!key) return null;
  // Always create a new instance to use the latest key from the environment
  return new GoogleGenAI({ apiKey: key });
};

// --- Components ---


const isResponseCorrectForSlide = (slide: any, response: any) => {
  if (response === undefined || response === null) return false;

  if (slide.type === 'quiz-single' || slide.type === 'boolean') {
    const correctIdx = slide.content.options?.findIndex((o: any) => o.isCorrect);
    return response === correctIdx;
  }

  if (slide.type === 'quiz-multi') {
    const correctIndices = (slide.content.options || [])
      .map((o: any, i: number) => (o.isCorrect ? i : -1))
      .filter((i: number) => i !== -1);
    return Array.isArray(response)
      && response.length === correctIndices.length
      && response.every((r: any) => correctIndices.includes(r));
  }

  if (slide.type === 'hotspot') {
    const hotspot = slide.content.hotspot;
    if (!hotspot || typeof response?.x !== 'number' || typeof response?.y !== 'number') return false;
    const dist = Math.sqrt(Math.pow(response.x - hotspot.x, 2) + Math.pow(response.y - hotspot.y, 2));
    return dist <= hotspot.radius;
  }

  if (slide.type === 'labeling') {
    const labels = slide.content.labels || [];
    if (!labels.length || !response || typeof response !== 'object') return false;
    let correctCount = 0;
    labels.forEach((label: any) => {
      const pos = response[label.id];
      if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return;
      const dist = Math.sqrt(Math.pow(pos.x - label.x, 2) + Math.pow(pos.y - label.y, 2));
      if (dist < 14) correctCount++;
    });
    return correctCount === labels.length;
  }

  if (slide.type === 'matching') {
    const pairs = slide.content.pairs || [];
    if (pairs.length === 0 || !response || typeof response !== 'object') return false;
    return pairs.every((p: any) => response[p.id] === p.id);
  }

  if (slide.type === 'ordering') {
    const orderingItems = slide.content.orderingItems || [];
    if (!Array.isArray(response) || response.length !== orderingItems.length) return false;
    return orderingItems.every((item: any, index: number) => response[index] === item.id || response[index] === item.text);
  }

  if (slide.type === 'categorization') {
    const categoryItems = slide.content.categoryItems || [];
    if (!categoryItems.length || !response) return false;
    if (Array.isArray(response)) {
      return categoryItems.every((item: any) => {
        const found = response.find((entry: any) => entry?.id === item.id || entry?.text === item.text);
        return found?.category === item.category;
      });
    }
    if (typeof response !== 'object') return false;
    return categoryItems.every((item: any) => response[item.id] === item.category || response[item.text] === item.category);
  }

  if (slide.type === 'open-question') {
    const normalize = (value: string) => value
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');

    const expectedRaw = String(slide.content?.expectedAnswer || '').trim();
    const learnerRaw = typeof response === 'string' ? response : String(response || '');
    if (!expectedRaw || !learnerRaw.trim()) return false;

    const expectedAnswers = expectedRaw
      .split(/\r?\n|\|/)
      .map((item: string) => normalize(item))
      .filter(Boolean);

    const learnerAnswer = normalize(learnerRaw);
    return expectedAnswers.includes(learnerAnswer);
  }

  return false;
};

const getResponseForSlide = (student: any, index: number, slide?: any) => {
  const rawResponses = student?.responses;
  if (rawResponses == null) return undefined;

  const responses = typeof rawResponses === 'string'
    ? (() => {
        try { return JSON.parse(rawResponses); } catch { return rawResponses; }
      })()
    : rawResponses;

  if (Array.isArray(responses)) return responses[index];
  if (typeof responses === 'object') {
    if (responses[index] !== undefined) return responses[index];
    if (responses[String(index)] !== undefined) return responses[String(index)];
    if (slide?.id && responses[slide.id] !== undefined) return responses[slide.id];
  }

  return undefined;
};

const getManualGradeForStudentSlide = (reportData: any, student: any, slide: any) =>
  (reportData?.manualGrades || []).find((grade: any) =>
    String(grade.studentId) === String(student.id) && String(grade.slideId) === String(slide.id)
  );

const getReportQuestionStats = (reportData: any) => {
  const students = reportData?.students || [];
  const manualGrades = reportData?.manualGrades || [];
  return (reportData?.slides || []).flatMap((slide: any, index: number) => {
    const slideGrades = manualGrades.filter((grade: any) => String(grade.slideId) === String(slide.id));
    const autoGradedType = ['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(slide.type);
    if (!autoGradedType && slideGrades.length === 0) return [];
    if (slide.type === 'open-question' && !String(slide.content?.expectedAnswer || '').trim() && slideGrades.length === 0) return [];

    const records = students.map((student: any) => ({
      student,
      response: getResponseForSlide(student, index, slide),
      manualGrade: getManualGradeForStudentSlide(reportData, student, slide),
      attempts: student.attempts?.[String(slide.id)] || student.attempts?.[String(index)] || [],
    })).filter((entry: any) =>
      (entry.response !== undefined && entry.response !== null) || !!entry.manualGrade
    );
    const correctCount = records.filter((entry: any) =>
      entry.manualGrade ? true : isResponseCorrectForSlide(slide, entry.response)
    ).length;
    const attemptsCount = records.reduce((sum: number, entry: any) => sum + Math.max(1, entry.attempts.length), 0);
    const improvedCount = records.filter((entry: any) =>
      entry.attempts.length > 1 && entry.attempts[entry.attempts.length - 1].pointsEarned > entry.attempts[0].pointsEarned
    ).length;
    let mostCommonWrongAnswer: string | null = null;
    if (slide.type === 'quiz-single' || slide.type === 'boolean') {
      const wrongAnswers = new Map<string, number>();
      records.forEach((entry: any) => {
        if (!isResponseCorrectForSlide(slide, entry.response) && Number.isInteger(entry.response)) {
          const optionText = slide.content.options?.[entry.response]?.text || String(entry.response);
          wrongAnswers.set(optionText, (wrongAnswers.get(optionText) || 0) + 1);
        }
      });
      mostCommonWrongAnswer = [...wrongAnswers.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] || null;
    }

    return [{
      index,
      title: slide.content?.title || `Въпрос ${index + 1}`,
      type: slide.type,
      responsesCount: records.length,
      attemptsCount,
      improvedCount,
      mostCommonWrongAnswer,
      correctCount,
      participation: students.length ? (records.length / students.length) * 100 : 0,
      accuracy: records.length ? (correctCount / records.length) * 100 : 0,
    }];
  });
};

// --- Auth Components ---

// --- Pages ---

// --- Components ---

const ReportsDashboard = ({ user }: { user: User }) => {
  const [reports, setReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();


  useEffect(() => {
    const fetchReports = async () => {
      try {
        const res = await apiFetch('/api/reports', {
          headers: {  }
        });
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        setReports(data);
        setError(null);
      } catch (error) {
        console.error("Error fetching reports:", error);
        setError('Не успяхме да заредим архивa. Опитайте отново.');
      } finally {
        setLoading(false);
      }
    };
    fetchReports();
  }, [user.id]);

  const deleteReport = async (id: string) => {
    if (!confirm('Сигурни ли сте, че искате да изтриете този доклад?')) return;
    try {
      setReports(prev => prev.filter(r => r.id !== id));
      const res = await apiFetch(`/api/reports/${id}`, {
        method: 'DELETE',
        headers: {  }
      });
      if (!res.ok) throw new Error('Delete failed');
    } catch (err) {
      console.error("Delete report failed", err);
      alert("Грешка при изтриването на доклада.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-8">
      <div className="flex justify-between items-center mb-12">
        <div>
          <h1 className="text-4xl font-black text-gray-900 mb-2 tracking-tight">Архив на сесиите</h1>
          <p className="text-gray-400 font-medium">Прегледайте резултатите от проведените уроци.</p>
        </div>
        <Button variant="secondary" onClick={() => navigate('/')} className="px-6">
          <ArrowLeft className="w-4 h-4" /> Обратно
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20" aria-live="polite">
          <Loader2 className="w-12 h-12 animate-spin text-indigo-600" />
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-100 rounded-2xl p-6 text-rose-600 font-semibold" role="alert">{error}</div>
      ) : (
        <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden">
          <ReportsList
            reports={reports}
            onOpen={(reportId) => navigate(`/reports/${reportId}`)}
            onDelete={deleteReport}
          />
        </div>
      )}
    </div>
  );
};

const ReportDetail = ({ user }: { user: User }) => {
  const { id } = useParams();
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const reportAnalytics = useMemo(() => {
    if (!report?.data?.students) return null;

    const students = [...report.data.students].sort((a: any, b: any) => b.score - a.score);
    const totalStudents = students.length;
    const totalSlides = report.data?.slides?.length || 0;
    const averageScore = totalStudents
      ? students.reduce((acc: number, s: any) => acc + (s.score || 0), 0) / totalStudents
      : 0;


    const slideStats = getReportQuestionStats(report.data)
      .sort((a: any, b: any) => b.accuracy - a.accuracy);
    const trackableSlides = slideStats.map((stat: any) => ({
      slide: report.data.slides[stat.index],
      idx: stat.index,
    }));

    const atRiskList = students
      .map((student: any) => {
        const attempted = trackableSlides.filter(({ idx, slide }: any) => {
          const response = getResponseForSlide(student, idx, slide);
          return (response !== undefined && response !== null) || !!getManualGradeForStudentSlide(report.data, student, slide);
        });
        const correct = attempted.filter(({ idx, slide }: any) => {
          const manualGrade = getManualGradeForStudentSlide(report.data, student, slide);
          if (manualGrade) return true;
          const response = getResponseForSlide(student, idx, slide);
          return isResponseCorrectForSlide(slide, response);
        }).length;
        const activityRate = trackableSlides.length ? attempted.length / trackableSlides.length : 1;
        const accuracyRate = attempted.length ? correct / attempted.length : 0;
        const signals = getRiskSignals({ activityRate, accuracyRate, score: student.score || 0 });
        return {
          ...student,
          signals,
          activityRate,
          accuracyRate,
        };
      })
      .filter((student: any) => student.signals.length > 0)
      .sort((a: any, b: any) => b.signals.length - a.signals.length || a.score - b.score)
      .slice(0, 5);

    return {
      students,
      totalStudents,
      totalSlides,
      averageScore,
      topStudent: students[0],
      lowStudent: students[students.length - 1],
      slideStats,
      atRiskCount: atRiskList.length,
      atRiskList,
    };
  }, [report]);

  useEffect(() => {
    const fetchReport = async () => {
      try {
        const res = await apiFetch(`/api/reports/${id}`, {
          headers: {  }
        });
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        setReport(data);
      } catch (err) {
        console.error("Error fetching report:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchReport();
  }, [id, user.id]);

  const downloadPDF = async () => {
    try {
    const [{ jsPDF }, autoTableModule] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable')
    ]);
    const autoTable = autoTableModule.default;
    const doc = new jsPDF();
    let pdfFont = 'helvetica';

    try {
      const fontUrl = 'https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Regular.ttf';
      const fontRes = await fetch(fontUrl);
      const fontBuffer = await fontRes.arrayBuffer();
      const fontBase64 = btoa(
        new Uint8Array(fontBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
      );
      doc.addFileToVFS('Roboto-Regular.ttf', fontBase64);
      doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
      pdfFont = 'Roboto';
      doc.setFont(pdfFont);
    } catch (e) {
      console.warn("Could not load Cyrillic font", e);
    }

    doc.setFontSize(22);
    doc.text("Отчет от презентация", 105, 20, { align: "center" });
    
    doc.setFontSize(16);
    doc.text(report.presentationTitle || 'Без заглавие', 105, 30, { align: "center" });
    
    doc.setFontSize(12);
    const dateStr = report.createdAt ? new Date(report.createdAt).toLocaleDateString('bg-BG') : '...';
    doc.text(`Дата: ${dateStr}`, 20, 45);
    
    const sortedStudents = [...(report.data.students || [])].sort((a: any, b: any) => b.score - a.score);
    const tableData = sortedStudents.map((student: any, i: number) => [i + 1, student.name, student.score]);

    autoTable(doc, {
      startY: 60,
      head: [['#', 'Име на ученик', 'Точки']],
      body: tableData,
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229], font: pdfFont, fontStyle: 'normal' },
      styles: { font: pdfFont, fontStyle: 'normal' }
    });

    let currentY = (doc as any).lastAutoTable.finalY + 20;
    doc.setFontSize(16);
    doc.text("Анализ по въпроси", 20, currentY);
    currentY += 10;

    const questionStats = getReportQuestionStats(report.data).map((stat: any) => ({
      idx: stat.index,
      title: stat.title,
      accuracy: stat.accuracy,
      participation: stat.participation,
      correctCount: stat.correctCount,
      responses: stat.responsesCount,
      attempts: stat.attemptsCount,
      improved: stat.improvedCount,
      commonWrongAnswer: stat.mostCommonWrongAnswer,
    }));

    questionStats.forEach((item: any) => {
      if (currentY > 250) {
        doc.addPage();
        currentY = 20;
        doc.setFont(pdfFont);
      }

      doc.setFontSize(12);
      doc.text(`${item.idx + 1}. ${item.title}`, 20, currentY);
      currentY += 7;
      doc.text(`Успеваемост: ${item.accuracy.toFixed(1)}% (${item.correctCount}/${item.responses})`, 20, currentY);
      currentY += 7;
      doc.text(`Участие: ${item.participation.toFixed(1)}%`, 20, currentY);
      currentY += 7;
      doc.text(`Опити: ${item.attempts} • Подобрили: ${item.improved}`, 20, currentY);
      currentY += 7;
      if (item.commonWrongAnswer) {
        const wrongAnswerLines = doc.splitTextToSize(`Чест грешен отговор: ${item.commonWrongAnswer}`, 170);
        doc.text(wrongAnswerLines, 20, currentY);
        currentY += wrongAnswerLines.length * 6;
      }
      currentY += 4;
    });

    const manualGrades = report.data?.manualGrades || [];
    if (manualGrades.length > 0) {
      if (currentY > 240) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(15);
      doc.text('Оценки от учителя', 20, currentY);
      currentY += 8;
      doc.setFontSize(11);
      manualGrades.forEach((grade: any) => {
        if (currentY > 275) {
          doc.addPage();
          currentY = 20;
        }
        doc.text(`${grade.slideTitle} — ${grade.studentName}: +${grade.points} т.`, 20, currentY);
        currentY += 6;
      });
    }

    const atRiskList = reportAnalytics?.atRiskList || [];
    if (atRiskList.length > 0) {
      if (currentY > 240) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(15);
      doc.text('Teacher highlights (Рискови ученици)', 20, currentY);
      currentY += 8;
      doc.setFontSize(11);
      atRiskList.forEach((student: any) => {
        doc.text(`- ${student.name}: ${student.signals.join(', ')}`, 20, currentY);
        currentY += 6;
      });
    }

    doc.save(`report-${report.id}.pdf`);
    } catch (err) {
      console.error('Failed to generate PDF report', err);
      alert('PDF отчетът не можа да се генерира. Опитайте отново.');
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center">
        <XCircle className="w-16 h-16 text-rose-500 mx-auto mb-4" />
        <h2 className="text-2xl font-bold mb-2">Докладът не е намерен</h2>
        <Button variant="ghost" onClick={() => navigate('/reports')} className="mx-auto">
          <ArrowLeft className="w-4 h-4" /> Обратно към списъка
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-8">
      <div className="flex justify-between items-center mb-12">
        <Button variant="ghost" onClick={() => navigate('/reports')}>
          <ArrowLeft className="w-4 h-4" /> Обратно
        </Button>
        <Button variant="primary" onClick={() => { void downloadPDF(); }}>
          <Download className="w-4 h-4" /> Изтегли PDF
        </Button>
      </div>

      <Card className="mb-8">
        <h1 className="text-3xl font-black mb-2">{report.presentationTitle}</h1>
        <p className="text-gray-500">
          Проведена на {formatReportDate(report.createdAt)}
        </p>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <Card className="text-center">
          <div className="text-3xl font-black text-indigo-600 mb-1">{reportAnalytics?.totalStudents || 0}</div>
          <div className="text-xs font-bold text-gray-400 uppercase">Ученици</div>
        </Card>
        <Card className="text-center">
          <div className="text-3xl font-black text-green-600 mb-1">{Math.round(reportAnalytics?.averageScore || 0)}</div>
          <div className="text-xs font-bold text-gray-400 uppercase">Среден резултат</div>
        </Card>
        <Card className="text-center">
          <div className="text-3xl font-black text-orange-600 mb-1">{reportAnalytics?.totalSlides || 0}</div>
          <div className="text-xs font-bold text-gray-400 uppercase">Слайда</div>
        </Card>
        <Card className="text-center">
          <div className="text-3xl font-black text-purple-600 mb-1">{Math.round((reportAnalytics?.slideStats?.reduce((acc: number, s: any) => acc + s.accuracy, 0) || 0) / ((reportAnalytics?.slideStats?.length || 1))) || 0}%</div>
          <div className="text-xs font-bold text-gray-400 uppercase">Средна успеваемост</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <Card>
          <h2 className="text-lg font-black mb-4">Топ представяне</h2>
          {reportAnalytics?.topStudent ? (
            <div className="flex items-center justify-between p-4 bg-emerald-50 rounded-xl border border-emerald-100">
              <span className="font-bold text-emerald-900">{reportAnalytics.topStudent.name}</span>
              <span className="text-emerald-700 font-black">{reportAnalytics.topStudent.score} т.</span>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Няма налични данни.</p>
          )}
        </Card>
        <Card>
          <h2 className="text-lg font-black mb-4">Най-нисък резултат</h2>
          {reportAnalytics?.lowStudent ? (
            <div className="flex items-center justify-between p-4 bg-amber-50 rounded-xl border border-amber-100">
              <span className="font-bold text-amber-900">{reportAnalytics.lowStudent.name}</span>
              <span className="text-amber-700 font-black">{reportAnalytics.lowStudent.score} т.</span>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Няма налични данни.</p>
          )}
        </Card>
      </div>

      <Card className="mb-8">
        <h2 className="text-xl font-bold mb-4">Teacher highlights</h2>
        <p className="text-sm text-amber-700 font-semibold mb-3">⚠ Рискови ученици: <span className="font-black">{reportAnalytics?.atRiskCount || 0}</span></p>
        {(reportAnalytics?.atRiskList || []).length > 0 ? (
          <div className="space-y-2">
            {reportAnalytics?.atRiskList.map((student: any, idx: number) => (
              <div key={idx} className="p-3 rounded-xl bg-amber-50 border border-amber-100 text-sm text-amber-900">
                <span className="font-black">{student.name}</span>
                <span className="ml-2">{student.signals.join(', ')}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">Няма засечени рискови ученици по зададените прагове.</p>
        )}
      </Card>

      <Card className="mb-8">
        <h2 className="text-xl font-bold mb-6">Успеваемост по въпроси</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={(reportAnalytics?.slideStats || []).slice(0, 12).map((slide: any) => ({
              name: `#${slide.index + 1}`,
              accuracy: Number(slide.accuracy.toFixed(1)),
              participation: Number(slide.participation.toFixed(1)),
            }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 12 }} />
              <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="accuracy" name="Успеваемост %" fill="#4f46e5" radius={[8, 8, 0, 0]} />
              <Bar dataKey="participation" name="Участие %" fill="#10b981" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="mb-8">
        <h2 className="text-xl font-bold mb-6">Резултати по ученици</h2>
        <div className="space-y-4">
          {(reportAnalytics?.students || []).map((student: any, idx: number) => (
            <div key={idx} className="flex items-center justify-between p-4 bg-gray-50 rounded-xl">
              <div className="flex items-center gap-4">
                <div className="w-8 h-8 bg-white rounded-lg flex items-center justify-center font-bold text-indigo-600 shadow-sm">
                  {idx + 1}
                </div>
                <span className="font-bold text-gray-700">{student.name}</span>
              </div>
              <div className="text-sm font-bold text-indigo-600">{student.score} т.</div>
            </div>
          ))}
        </div>
      </Card>

      {(report.data?.manualGrades || []).length > 0 && (
        <Card className="mb-8">
          <h2 className="text-xl font-bold mb-6">Оценки от учителя</h2>
          <div className="space-y-3">
            {report.data.manualGrades.map((grade: any, idx: number) => (
              <div key={`${grade.slideId}-${grade.studentId}-${idx}`} className="flex items-center justify-between gap-4 rounded-xl bg-emerald-50 p-4">
                <div>
                  <div className="font-bold text-gray-800">{grade.slideTitle}</div>
                  <div className="text-sm text-gray-600">{grade.studentName} · Верен отговор</div>
                </div>
                <div className="font-bold text-emerald-700">+{grade.points} т.</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <h2 className="text-xl font-bold mb-6">Детайл по въпроси</h2>
        <div className="space-y-3">
          {(reportAnalytics?.slideStats || []).map((slide: any) => (
            <div key={slide.index} className="p-4 rounded-xl border border-gray-100 bg-white">
              <div className="flex justify-between items-center gap-3 mb-2">
                <div className="font-semibold text-gray-800">#{slide.index + 1} • {slide.title}</div>
                <div className="text-sm font-bold text-indigo-600">{slide.accuracy.toFixed(1)}%</div>
              </div>
              <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden mb-2">
                <div className="h-full bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, slide.accuracy))}%` }} />
              </div>
              <div className="text-xs text-gray-500">Отговорили: {slide.responsesCount}/{reportAnalytics?.totalStudents || 0} • Верни: {slide.correctCount} • Опити: {slide.attemptsCount}</div>
              {slide.mostCommonWrongAnswer && <div className="mt-1 text-xs text-amber-700">Чест грешен отговор: {slide.mostCommonWrongAnswer}</div>}
              {slide.improvedCount > 0 && <div className="mt-1 text-xs text-emerald-700">Подобрили резултата след повторен опит: {slide.improvedCount}</div>}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};


type LiveActivityHost = {
  id: string;
  type: 'poll' | 'wordcloud' | 'free-response' | 'whiteboard';
  question: string;
  options?: string[];
  counts?: { option: string; count: number }[];
  words?: { word: string; count: number }[];
  responses?: { value: string; count: number }[];
  drawings?: { id: string; value: string }[];
  totalResponses: number;
};

type LiveActivityStudent = {
  id: string;
  type: 'poll' | 'wordcloud' | 'free-response' | 'whiteboard';
  question: string;
  options?: string[];
};

const Dashboard = ({ user, onLogout }: { user: User, onLogout: () => void }) => {
  const [presentations, setPresentations] = useState<Presentation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSourceText, setAiSourceText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [shareTarget, setShareTarget] = useState<Presentation | null>(null);
  const [shareMetadata, setShareMetadata] = useState({ subject: '', grade: '', description: '' });
  const [isSavingShare, setIsSavingShare] = useState(false);
  const [shareRightsConfirmed, setShareRightsConfirmed] = useState(false);
  const navigate = useNavigate();


  useEffect(() => {
    const fetchPresentations = async () => {
      try {
        const res = await apiFetch('/api/presentations', {
          headers: {  }
        });
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        setPresentations(data);
        setLoadError(null);
      } catch (error) {
        console.error("Error fetching presentations:", error);
        setLoadError('Не успяхме да заредим презентациите.');
      } finally {
        setLoading(false);
      }
    };

    fetchPresentations();
    // Poll for updates every 10 seconds since we don't have real-time sync for the list anymore
    const interval = setInterval(fetchPresentations, 10000);
    return () => clearInterval(interval);
  }, [user.id]);

  const createNew = async () => {
    try {
      const res = await apiFetch('/api/presentations', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',

        },
        body: JSON.stringify({ title: 'Нова презентация' })
      });
      const data = await res.json();
      navigate(`/edit/${data.id}`);
    } catch (err) {
      alert('Грешка при създаване на урок.');
    }
  };

  const generatePresentationWithAI = async () => {
    if (!aiPrompt.trim() && !aiSourceText.trim()) return;
    
    if (!globalGeminiApiKey) await fetchConfig();
    let ai = getAIInstance();
    
    if (!ai && (window as any).aistudio) {
      const hasKey = await (window as any).aistudio.hasSelectedApiKey();
      if (!hasKey) await (window as any).aistudio.openSelectKey();
      ai = getAIInstance();
    }

    if (!ai) {
      alert('Моля, конфигурирайте Gemini API ключ.');
      return;
    }

    setIsGenerating(true);
    try {
      const systemInstruction = `Вие сте експерт по образование. Генерирайте JSON обект за нова презентация на български език.
      Формат: { "title": "...", "slides": [{ "type": "...", "content": { "title": "...", "body": "...", "options": [...], "imageUrl": "...", "hotspot": {...}, "labels": [...] } }] }
      Налични типове слайдове: title, text-image, quiz-single, quiz-multi, open-question, free-response, boolean, hotspot, labeling, matching, ordering, categorization.
      Генерирайте между 5 и 10 слайда. Смесете информация с интерактивни въпроси.`;

      const userPrompt = `Създай цялостна презентация въз основа на следното:
      Тема: ${aiPrompt}
      Изходен текст: ${aiSourceText}`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: userPrompt,
        config: { systemInstruction, responseMimeType: "application/json" }
      });

      const generatedData = JSON.parse(response.text);
      
      const res = await apiFetch('/api/presentations', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',

        },
        body: JSON.stringify({
          title: generatedData.title || aiPrompt || 'Нова презентация',
          slides: generatedData.slides.map((s: any) => ({ ...s, id: nanoid(10) }))
        })
      });

      const data = await res.json();
      navigate(`/edit/${data.id}`);
    } catch (error: any) {
      console.error("AI Generation failed:", error);
      alert(`Грешка при генерирането: ${error.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const uploadPresentation = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const content = e.target?.result as string;
        const imported = JSON.parse(content);
        
        if (typeof imported !== 'object' || imported === null) {
          throw new Error('Invalid JSON format');
        }

        // Remove the old ID if it exists
        const { id, ...presentationData } = imported;
        
        const res = await apiFetch('/api/presentations', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',

          },
          body: JSON.stringify({
            ...presentationData,
            teacherId: user.id
          })
        });

        if (!res.ok) throw new Error('Upload failed');
        
        alert('Урокът е качен успешно!');
        // Refresh the list
        const listRes = await apiFetch('/api/presentations', {
          headers: {  }
        });
        if (listRes.ok) {
          const data = await listRes.json();
          setPresentations(data);
        }
        
        // Reset input so the same file can be selected again
        event.target.value = '';
      } catch (err) {
        console.error("Upload error:", err);
        alert('Невалиден файл или грешка при качване.');
      }
    };
    reader.readAsText(file);
  };

  const exportPresentation = async (p: Presentation) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.title.replace(/\s+/g, '_')}.json`;
    a.click();
  };

  const deletePresentation = async (id: string) => {
    if (!id) return;
    if (!confirm('Сигурни ли сте, че искате да изтриете този урок?')) return;
    
    try {
      setPresentations(prev => prev.filter(p => p.id !== id));
      const res = await apiFetch(`/api/presentations/${id}`, {
        method: 'DELETE',
        headers: {  }
      });
      if (!res.ok) throw new Error('Delete failed');
    } catch (error: any) {
      console.error("Delete failed:", error);
      alert('Възникна грешка при изтриването.');
    }
  };


  const openShareDialog = (id: string) => {
    const presentation = presentations.find((item) => item.id === id);
    if (!presentation) return;
    setShareMetadata({
      subject: presentation.library_subject || '',
      grade: presentation.library_grade || '',
      description: presentation.library_description || '',
    });
    setShareRightsConfirmed(false);
    setShareTarget(presentation);
  };

  const togglePresentationSharing = async (id: string, currentlyShared: boolean) => {
    if (!currentlyShared) {
      openShareDialog(id);
      return;
    }
    if (!confirm('Урокът ще бъде скрит от библиотеката. Вече направените копия при други учители ще останат.')) return;
    try {
      const res = await apiFetch(`/api/presentations/${id}/share`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isShared: false }),
      });
      if (!res.ok) throw new Error('Unshare failed');
      setPresentations((current) => current.map((item) => item.id === id ? { ...item, is_shared: 0 } : item));
    } catch (error) {
      alert('Не успяхме да премахнем урока от библиотеката.');
    }
  };

  const publishPresentation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!shareTarget) return;
    setIsSavingShare(true);
    try {
      const res = await apiFetch(`/api/presentations/${shareTarget.id}/share`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isShared: true, ...shareMetadata }),
      });
      if (!res.ok) throw new Error('Share failed');
      setPresentations((current) => current.map((item) => item.id === shareTarget.id
        ? { ...item, is_shared: 1, library_subject: shareMetadata.subject, library_grade: shareMetadata.grade, library_description: shareMetadata.description }
        : item));
      setShareTarget(null);
    } catch (error) {
      alert('Не успяхме да публикуваме урока в библиотеката.');
    } finally {
      setIsSavingShare(false);
    }
  };

  const handleLogout = async () => {
    if (!auth) {
      onLogout();
      return;
    }

    await signOut(auth);
    onLogout();
  };

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-8">
      <div className="mb-8 flex flex-col gap-4 sm:mb-12 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <div className="w-16 h-16 bg-indigo-500 rounded-3xl flex items-center justify-center text-white shadow-2xl shadow-indigo-200">
            <Monitor className="w-8 h-8" />
          </div>
          <div>
            <h1 className="truncate text-2xl font-black text-gray-900 tracking-tight sm:text-4xl">Здравейте, {user.name}!</h1>
            <div className="flex items-center gap-2 text-emerald-500 font-bold text-[10px] uppercase tracking-widest mt-1">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Облачна синхронизация: Активна
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 sm:gap-3">
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 sm:h-auto sm:w-auto sm:!px-4 sm:!py-2" title="Библиотека с уроци" aria-label="Библиотека с уроци" onClick={() => navigate('/library')}>
            <BookOpen className="w-4 h-4" /><span className="hidden sm:inline">Библиотека</span>
          </Button>
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 sm:h-auto sm:w-auto sm:!px-4 sm:!py-2" title="Доклади" aria-label="Доклади" onClick={() => navigate('/reports')}>
            <FileText className="w-4 h-4" /><span className="hidden sm:inline">Доклади</span>
          </Button>
          <Button variant="ghost" className="h-10 w-10 !px-0 !py-0 text-red-500 hover:bg-red-50 sm:h-auto sm:w-auto sm:!px-4 sm:!py-2" title="Изход" aria-label="Изход" onClick={handleLogout}>
            <LogOut className="w-4 h-4" /><span className="hidden sm:inline">Изход</span>
          </Button>
        </div>
      </div>

        <div className="mb-8 flex flex-col gap-4 rounded-[2rem] border border-white bg-white/60 p-4 shadow-xl shadow-slate-200/50 backdrop-blur-xl md:flex-row md:items-center md:justify-between sm:p-6">
          <div className="hidden gap-3 md:flex lg:gap-4">
            <Button onClick={createNew} className="h-12 px-5">
              <Plus className="w-5 h-5" /> Нов урок
            </Button>
            <Button onClick={() => setShowAiModal(true)} variant="secondary" className="h-12 px-5 border-indigo-200 text-indigo-600">
              <Zap className="w-5 h-5" /> Създай с AI
            </Button>
            <label className="cursor-pointer" title="Импортирай урок">
              <div className="flex h-12 items-center justify-center gap-2 rounded-xl border border-gray-100 bg-white px-5 font-semibold text-gray-600 shadow-sm transition-all hover:bg-indigo-50 hover:text-indigo-600 active:scale-95">
                <Download className="w-4 h-4" /> Импортирай урок
              </div>
              <input type="file" className="hidden" accept=".json" onChange={uploadPresentation} />
            </label>
          </div>
          <p className="md:hidden text-sm text-gray-500">Редактирането е удобно на таблет и компютър.</p>
          <div className="flex items-center justify-end gap-6">
            <div className="flex flex-col items-end">
              <div className="text-[10px] font-black text-indigo-300 uppercase tracking-[0.2em]">
                {presentations.length} ПРЕЗЕНТАЦИИ
              </div>
              <button 
                onClick={async () => {
                  if (confirm('ВНИМАНИЕ: Това ще изтрие ВСИЧКИ ваши уроци и отчети от сървъра завинаги. Сигурни ли сте?')) {
                    await apiFetch('/api/user/purge', { 
                      method: 'POST', 
                      headers: {  } 
                    });
                    window.location.reload();
                  }
                }}
                className="text-[9px] text-red-400 hover:text-red-600 font-bold uppercase mt-1 transition-colors"
              >
                Изтрий всички мои данни
              </button>
            </div>
          </div>
        </div>

        <div className="mb-12 bg-emerald-50 border border-emerald-100 p-6 rounded-3xl flex items-start gap-4">
          <ShieldCheck className="w-6 h-6 text-emerald-500 mt-1" />
          <div>
            <h4 className="font-bold text-emerald-900">Вашите данни са защитени</h4>
            <p className="text-sm text-emerald-700 leading-relaxed">
              Системата използва <b>ефимерно съхранение</b>. Данните на учениците се пазят само по време на активната сесия. 
              Отчетите се съхраняват в защитен архив и можете да ги изтривате ръчно от секция „Доклади“.
            </p>
          </div>
        </div>


      {shareTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form onSubmit={(event) => { void publishPresentation(event); }} className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-black text-gray-900">Сподели урока</h2>
                <p className="mt-1 text-sm text-gray-500">{shareTarget.title}</p>
              </div>
              <button type="button" onClick={() => setShareTarget(null)} className="rounded-full p-2 text-gray-400 hover:bg-gray-100" aria-label="Затвори"><X className="h-5 w-5" /></button>
            </div>
            <p className="mb-5 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">
              Другите учители ще могат да го копират и редактират. Техните промени няма да засегнат твоя оригинал. Ученически резултати не се споделят.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-bold text-gray-700">
                Предмет
                <input required maxLength={80} value={shareMetadata.subject} onChange={(event) => setShareMetadata({ ...shareMetadata, subject: event.target.value })} className="rounded-xl border border-gray-200 px-3 py-2 font-normal" placeholder="Напр. История" />
              </label>
              <label className="grid gap-1 text-sm font-bold text-gray-700">
                Клас
                <input required maxLength={40} value={shareMetadata.grade} onChange={(event) => setShareMetadata({ ...shareMetadata, grade: event.target.value })} className="rounded-xl border border-gray-200 px-3 py-2 font-normal" placeholder="Напр. 5. клас" />
              </label>
              <label className="grid gap-1 text-sm font-bold text-gray-700 sm:col-span-2">
                Кратко описание
                <textarea maxLength={500} value={shareMetadata.description} onChange={(event) => setShareMetadata({ ...shareMetadata, description: event.target.value })} className="min-h-24 rounded-xl border border-gray-200 px-3 py-2 font-normal" placeholder="Какво ще научат учениците?" />
              </label>
            </div>
            <label className="mt-4 flex items-start gap-3 text-xs text-gray-600">
              <input type="checkbox" required checked={shareRightsConfirmed} onChange={(event) => setShareRightsConfirmed(event.target.checked)} className="mt-0.5" />
              Потвърждавам, че имам право да споделям урока и приложените материали.
            </label>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => setShareTarget(null)}>Отказ</Button>
              <Button type="submit" disabled={isSavingShare || !shareRightsConfirmed}>{isSavingShare ? 'Публикуване…' : 'Публикувай в библиотеката'}</Button>
            </div>
          </form>
        </div>
      )}

      {/* AI Modal for Dashboard */}
      <AnimatePresence>
        {showAiModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-[2.5rem] w-full max-w-2xl overflow-hidden shadow-2xl"
            >
              <div className="p-8 border-b border-gray-100 flex justify-between items-center bg-indigo-600 text-white">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center">
                    <Zap className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold">Създай урок с AI</h2>
                    <p className="text-indigo-100 text-sm">Опишете темата и AI ще подготви всичко</p>
                  </div>
                </div>
                <button onClick={() => setShowAiModal(false)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <div className="p-8 space-y-6">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-2">Тема на урока</label>
                  <input 
                    type="text" 
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="напр. Слънчевата система, Българското възраждане..."
                    className="w-full px-5 py-4 rounded-2xl border-2 border-gray-100 focus:border-indigo-500 outline-none transition-all text-lg"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-2">Допълнителен текст или източник (незадължително)</label>
                  <textarea 
                    value={aiSourceText}
                    onChange={(e) => setAiSourceText(e.target.value)}
                    placeholder="Поставете текст от учебник или статия тук..."
                    className="w-full h-40 px-5 py-4 rounded-2xl border-2 border-gray-100 focus:border-indigo-500 outline-none transition-all resize-none"
                  />
                </div>

                <div className="flex gap-4 pt-4">
                  <Button variant="secondary" className="flex-1 h-14" onClick={() => setShowAiModal(false)}>Отказ</Button>
                  <Button variant="primary" className="flex-[2] h-14 text-lg" onClick={generatePresentationWithAI} loading={isGenerating}>
                    Генерирай Урок
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="flex justify-center py-20" aria-live="polite">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
        </div>
      ) : loadError ? (
        <div className="bg-rose-50 border border-rose-100 rounded-2xl p-6 text-rose-600 font-semibold" role="alert">
          <p>{loadError}</p>
          <Button variant="secondary" className="mt-4" onClick={() => window.location.reload()}>Презареди</Button>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden">
          <PresentationsList
            presentations={presentations}
            onEdit={(presentationId) => navigate(`/edit/${presentationId}`)}
            onHost={(presentationId) => navigate(`/host/${presentationId}`)}
            onExport={exportPresentation}
            onDelete={deletePresentation}
            onToggleShare={togglePresentationSharing}
          />
        </div>
      )}
    </div>
  );
};


const SharedLibrary = () => {
  const [items, setItems] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/library?q=${encodeURIComponent(search)}`);
        if (!res.ok) throw new Error('Library request failed');
        const data = await res.json();
        if (!cancelled) {
          setItems(data);
          setError('');
        }
      } catch (err) {
        if (!cancelled) setError('Библиотеката не можа да се зареди.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  const copyLesson = async (id: string) => {
    setCopyingId(id);
    try {
      const res = await apiFetch(`/api/library/${id}/copy`, { method: 'POST' });
      if (!res.ok) throw new Error('Copy failed');
      const data = await res.json();
      navigate(`/edit/${data.id}`);
    } catch (err) {
      setError('Урокът не можа да бъде копиран. Опитай отново.');
      setCopyingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl p-5 sm:p-8">
      <div className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-gray-900 sm:text-4xl">Библиотека с уроци</h1>
          <p className="mt-2 text-gray-500">Разгледай споделени уроци и копирай такъв, който искаш да пригодиш към своя клас.</p>
        </div>
        <Button variant="ghost" onClick={() => navigate('/')}><ArrowLeft className="h-4 w-4" /> Моите уроци</Button>
      </div>

      <label className="mb-6 flex items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <Search className="h-5 w-5 text-gray-400" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} className="w-full bg-transparent outline-none" placeholder="Търси по урок, предмет, клас или автор" />
      </label>

      {error && <div role="alert" className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-600" /></div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-gray-200 bg-white p-10 text-center text-gray-500">
          Няма споделени уроци, които да отговарят на търсенето.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className="flex flex-col rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
              <div className="mb-3 flex flex-wrap gap-2 text-xs font-bold">
                {item.library_subject && <span className="rounded-full bg-indigo-50 px-3 py-1 text-indigo-700">{item.library_subject}</span>}
                {item.library_grade && <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">{item.library_grade}</span>}
              </div>
              <h2 className="text-xl font-black text-gray-900">{item.title || 'Урок без заглавие'}</h2>
              <p className="mt-1 text-sm text-gray-500">Автор: {item.author_name || 'Учител'} · {item.slide_count} слайда</p>
              {item.library_description && <p className="mt-3 text-sm leading-relaxed text-gray-700">{item.library_description}</p>}
              <div className="mt-auto pt-5">
                <Button className="w-full" onClick={() => { void copyLesson(item.id); }} disabled={copyingId === item.id}>
                  <Copy className="h-4 w-4" /> {copyingId === item.id ? 'Копиране…' : 'Копирай в моите уроци'}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

const Editor = ({ user }: { user: User }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved');
  const autoSaveTimerRef = useRef<number | null>(null);
  const skipInitialAutoSaveRef = useRef(true);
  const presentationRef = useRef<Presentation | null>(null);
  presentationRef.current = presentation;
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSourceText, setAiSourceText] = useState('');
  const [aiMode, setAiMode] = useState<'presentation' | 'quiz'>('presentation');
  const [showAiModal, setShowAiModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addModalTab, setAddModalTab] = useState<'new' | 'existing' | 'import' | 'ai'>('new');
  const [otherPresentations, setOtherPresentations] = useState<Presentation[]>([]);
  const [selectedPresentationId, setSelectedPresentationId] = useState<string | null>(null);
  const [selectedPresentationSlides, setSelectedPresentationSlides] = useState<Slide[]>([]);
  const [showStudentPreview, setShowStudentPreview] = useState(false);
  const [showSlideSettings, setShowSlideSettings] = useState(false);
  const [showPreflight, setShowPreflight] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [preflightIssues, setPreflightIssues] = useState<Array<{ index: number; message: string }>>([]);
  const [deletedSlideHistory, setDeletedSlideHistory] = useState<Array<{ slide: Slide; index: number; previousActiveIndex: number }>>([]);

  const fetchOtherPresentations = async () => {
    const q = query(collection(db, 'presentations'), where('teacherId', '==', user.id));
    const snapshot = await getDocs(q);
    const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Presentation));
    setOtherPresentations(data.filter((p: any) => p.id !== id));
  };

  const fetchSlidesForPresentation = async (pId: string) => {
    const docRef = doc(db, 'presentations', pId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      setSelectedPresentationSlides(docSnap.data().slides);
    }
  };

  const importSlides = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const imported = JSON.parse(e.target?.result as string);
        const newSlides = Array.isArray(imported) ? imported : (imported.slides || []);
        if (presentation) {
          setPresentation({
            ...presentation,
            slides: [...presentation.slides, ...newSlides.map((s: any) => ({ ...s, id: nanoid(10) }))]
          });
        }
        setShowAddModal(false);
      } catch (err) {
        alert('Невалиден файл.');
      }
    };
    reader.readAsText(file);
  };

  const slideCategories = [
    {
      title: 'Нови познания',
      items: [
        { type: 'text-image', label: 'Статичен', icon: Monitor, color: 'bg-sky-400' },
        { type: 'video', label: 'Видео', icon: Video, color: 'bg-rose-400' },
      ]
    },
    {
      title: 'Проверка на знание',
      items: [
        { type: 'quiz-single', label: 'Тестови', icon: CheckSquare, color: 'bg-indigo-400' },
        { type: 'boolean', label: 'Вярно/Грешно', icon: ListChecks, color: 'bg-emerald-400' },
        { type: 'matching', label: 'Свързване', icon: LinkIcon, color: 'bg-amber-400' },
        { type: 'ordering', label: 'Подреждане', icon: Move, color: 'bg-cyan-500' },
        { type: 'categorization', label: 'Категоризиране', icon: Layout, color: 'bg-lime-500' },
        { type: 'hotspot', label: 'Посочване (Област)', icon: MapPin, color: 'bg-violet-400' },
        { type: 'labeling', label: 'Етикети', icon: Move, color: 'bg-teal-400' },
        { type: 'open-question', label: 'Отворен', icon: MessageSquare, color: 'bg-fuchsia-400' },
      ]
    },
    {
      title: 'Обратна връзка',
      items: [
        { type: 'whiteboard', label: 'Рисуване', icon: Palette, color: 'bg-orange-500' },
        { type: 'free-response', label: 'Свободен отговор', icon: Type, color: 'bg-orange-400' },
      ]
    }
  ];

  const generateWithAI = async (mode: 'full' | 'single' = 'single') => {
    if (!aiPrompt.trim() && !aiSourceText.trim()) return;
    
    // Ensure we have the latest config
    if (!globalGeminiApiKey) {
      await fetchConfig();
    }

    let ai = getAIInstance();
    
    // If no key is found, try to open the selection dialog (AI Studio environment)
    if (!ai && (window as any).aistudio) {
      try {
        const hasKey = await (window as any).aistudio.hasSelectedApiKey();
        if (!hasKey) {
          await (window as any).aistudio.openSelectKey();
          // After opening, the key should be available in process.env.API_KEY
          ai = getAIInstance();
        }
      } catch (e) {
        console.error("Key selection failed:", e);
      }
    }

    if (!ai) {
      alert('Моля, конфигурирайте Gemini API ключ или изберете такъв чрез диалога за избор на ключ (горе вдясно или чрез настройките).');
      return;
    }

    setIsGenerating(true);
    try {
      const systemInstruction = mode === 'full' 
        ? `Вие сте експерт по образование. Генерирайте JSON масив от 5 до 8 интерактивни слайда на български език за цялостен урок.
          Налични типове: title, text-image, quiz-single, quiz-multi, open-question, free-response, boolean, hotspot, labeling, matching, ordering, categorization.
          Формат: [{ "type": "...", "content": { "title": "...", "body": "...", "options": [{ "text": "...", "isCorrect": boolean }], "imageUrl": "...", "hotspot": { "x": 50, "y": 50, "radius": 10 }, "labels": [{ "id": "...", "text": "...", "x": 50, "y": 50 }] } }]
          Важно: Създайте логическа последователност от информация и въпроси.`
        : `Вие сте експерт по образование. Генерирайте JSON масив от точно 1 интерактивен слайд на български език.
          Налични типове: title, text-image, quiz-single, quiz-multi, open-question, free-response, boolean, hotspot, labeling, matching, ordering, categorization.
          Формат: [{ "type": "...", "content": { "title": "...", "body": "...", "options": [{ "text": "...", "isCorrect": boolean }], "imageUrl": "...", "hotspot": { "x": 50, "y": 50, "radius": 10 }, "labels": [{ "id": "...", "text": "...", "x": 50, "y": 50 }] } }]
          Важно: Създайте съдържание, което точно отговаря на инструкцията.`;

      const userPrompt = mode === 'full'
        ? `Създай цялостен урок (5-8 слайда) въз основа на следното:
          Тема/Инструкция: ${aiPrompt}
          Изходен текст: ${aiSourceText}`
        : `Добави 1 нов слайд към презентацията въз основа на следното:
          Тема/Инструкция: ${aiPrompt}
          Изходен текст: ${aiSourceText}`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: userPrompt,
        config: { 
          systemInstruction,
          responseMimeType: "application/json" 
        }
      });

      if (!response.text) {
        throw new Error("Empty response from AI");
      }

      const generatedSlides = JSON.parse(response.text);
      if (presentation) {
        setPresentation({
          ...presentation,
          slides: [...presentation.slides, ...generatedSlides.map((s: any) => ({ ...s, id: nanoid(10) }))]
        });
      }
      setShowAiModal(false);
      setAiPrompt('');
      setAiSourceText('');
    } catch (error: any) {
      console.error("AI Generation failed:", error);
      
      const errorMsg = error.message || "";
      if (errorMsg.includes("Requested entity was not found") || errorMsg.includes("404") || errorMsg.includes("API_KEY_INVALID")) {
        if ((window as any).aistudio) {
          alert("Избраният API ключ е невалиден или няма достъп до модела. Моля, изберете нов ключ.");
          await (window as any).aistudio.openSelectKey();
        } else {
          alert("Грешка: Невалиден API ключ или моделът не е намерен. Проверете конфигурацията си.");
        }
      } else {
        alert(`Грешка при генерирането: ${error.message || "Моля опитайте пак."}`);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    const fetchPresentation = async () => {
      try {
        const res = await apiFetch(`/api/presentations/${id}`, {
          headers: {  }
        });
        if (!res.ok) throw new Error('Failed to fetch');
        const data = await res.json();
        skipInitialAutoSaveRef.current = true;
        setPresentation(data);
        setSaveStatus('saved');
      } catch (error) {
        console.error("Error fetching presentation:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchPresentation();
  }, [id, user.id]);

  const save = async () => {
    if (!presentation) return;
    const saveSnapshot = JSON.stringify(presentation);
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    setSaveStatus('saving');
    try {
      const res = await apiFetch(`/api/presentations/${id}`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',

        },
        body: saveSnapshot
      });
      if (!res.ok) throw new Error('Save failed');
      setSaveStatus(JSON.stringify(presentationRef.current) === saveSnapshot ? 'saved' : 'pending');
    } catch (error) {
      console.error("Save failed:", error);
      setSaveStatus('error');
    }
  };

  // Auto-save effect
  useEffect(() => {
    if (!presentation) return;
    if (skipInitialAutoSaveRef.current) {
      skipInitialAutoSaveRef.current = false;
      return;
    }

    setSaveStatus('pending');
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void save();
    }, 2000);

    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [presentation]);

  const addSlide = (type: SlideType) => {
    if (!presentation) return;
    const newSlide: Slide = {
      type,
      points: ['quiz-single', 'quiz-multi', 'boolean', 'labeling', 'hotspot', 'open-question', 'ordering', 'categorization'].includes(type) ? 1 : undefined,
      content: {
        title: type === 'title' ? 'Заглавие' : 'Нов Слайд',
        body: type === 'text-image' ? 'Въведете текст тук...' : '',
        options: (type === 'quiz-single' || type === 'quiz-multi') ? [
          { text: 'Опция 1', isCorrect: false },
          { text: 'Опция 2', isCorrect: false }
        ] : type === 'boolean' ? [
          { text: 'Вярно', isCorrect: true },
          { text: 'Грешно', isCorrect: false }
        ] : undefined,
        labels: type === 'labeling' ? [] : undefined,
        pairs: type === 'matching' ? [] : undefined,
        orderingItems: type === 'ordering' ? [
          { id: nanoid(), text: 'Първи елемент' },
          { id: nanoid(), text: 'Втори елемент' },
          { id: nanoid(), text: 'Трети елемент' }
        ] : undefined,
        categories: type === 'categorization' ? ['Категория 1', 'Категория 2'] : undefined,
        categoryItems: type === 'categorization' ? [
          { id: nanoid(), text: 'Елемент 1', category: 'Категория 1' },
          { id: nanoid(), text: 'Елемент 2', category: 'Категория 2' }
        ] : undefined,
        hotspot: type === 'hotspot' ? { x: 50, y: 50, radius: 10 } : undefined,
        placeholder: (type === 'open-question' || type === 'free-response') ? 'Напишете тук...' : undefined,
        expectedAnswer: type === 'open-question' ? '' : undefined,
        imageUrl: (type === 'text-image' || type === 'labeling' || type === 'hotspot' || type === 'whiteboard') ? '' : undefined,
        videoUrl: type === 'video' ? '' : undefined,
      }
    };
    const newSlides = [...presentation.slides];
    newSlides.splice(activeSlideIndex + 1, 0, newSlide);
    setPresentation({ ...presentation, slides: newSlides });
    setActiveSlideIndex(activeSlideIndex + 1);
  };

  const updateSlide = (updates: Partial<Slide>) => {
    if (!presentation) return;
    const newSlides = [...presentation.slides];
    newSlides[activeSlideIndex] = { ...newSlides[activeSlideIndex], ...updates };
    setPresentation({ ...presentation, slides: newSlides });
  };

  const updateContent = (updates: any) => {
    if (!presentation) return;
    const slide = presentation.slides[activeSlideIndex];
    updateSlide({ content: { ...slide.content, ...updates } });
  };

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (!presentation) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gray-50 p-8 text-center">
        <XCircle className="w-16 h-16 text-rose-500 mb-4" />
        <h2 className="text-2xl font-bold mb-2">Урокът не е намерен</h2>
        <p className="text-gray-500 mb-6">Възможно е урокът да е бил изтрит или да нямате достъп до него.</p>
        <Button onClick={() => navigate('/')}>Обратно към таблото</Button>
      </div>
    );
  }

  const activeSlide = presentation.slides[activeSlideIndex];
  const slideTypeLabels: Record<string, string> = {
    title: 'Заглавен слайд',
    'text-image': 'Текст и изображение',
    video: 'Видео',
    'quiz-single': 'Тест с един отговор',
    'quiz-multi': 'Тест с няколко отговора',
    boolean: 'Вярно или грешно',
    labeling: 'Постави етикетите',
    hotspot: 'Посочи област',
    'open-question': 'Въпрос със свободен отговор',
    'free-response': 'Свободен отговор',
    whiteboard: 'Бяла дъска',
    matching: 'Свържи по двойки',
    ordering: 'Подреди елементите',
    categorization: 'Разпредели по категории',
  };


  const reviewBeforeLaunch = () => {
    const issues: Array<{ index: number; message: string }> = [];
    if (!presentation.slides.length) issues.push({ index: 0, message: 'Урокът няма добавени слайдове.' });
    if (!presentation.title?.trim() && presentation.slides.length) issues.push({ index: 0, message: 'Липсва заглавие на урока.' });
    presentation.slides.forEach((slide, index) => {
      if (!slide.content.title?.trim()) issues.push({ index, message: 'Липсва заглавие.' });
      if (['quiz-single', 'boolean'].includes(slide.type) && !slide.content.options?.some(option => option.isCorrect)) {
        issues.push({ index, message: 'Няма отбелязан верен отговор.' });
      }
      if (slide.type === 'quiz-multi' && !slide.content.options?.some(option => option.isCorrect)) {
        issues.push({ index, message: 'Избери поне един верен отговор.' });
      }
      if (slide.type === 'labeling' && !slide.content.labels?.length) issues.push({ index, message: 'Няма добавени етикети за поставяне.' });
      if (slide.type === 'hotspot' && !slide.content.hotspot) issues.push({ index, message: 'Не е зададена област за посочване.' });
      if (slide.type === 'matching' && !slide.content.pairs?.length) issues.push({ index, message: 'Добави поне една двойка за свързване.' });
      if (slide.type === 'ordering' && (slide.content.orderingItems?.length || 0) < 2) issues.push({ index, message: 'Добави поне два елемента за подреждане.' });
      if (slide.type === 'categorization' && (!slide.content.categories?.length || !slide.content.categoryItems?.length)) issues.push({ index, message: 'Добави категории и елементи за разпределяне.' });
    });
    setPreflightIssues(issues);
    setShowPreflight(true);
  };

  const previewSlide = presentation.slides[previewIndex];

  const undoDeleteSlide = () => {
    const last = deletedSlideHistory[deletedSlideHistory.length - 1];
    if (!last || !presentation) return;
    const slides = [...presentation.slides];
    slides.splice(Math.min(last.index, slides.length), 0, last.slide);
    setPresentation({ ...presentation, slides });
    setActiveSlideIndex(last.previousActiveIndex);
    setDeletedSlideHistory(deletedSlideHistory.slice(0, -1));
  };
  return (
    <>
    <div className="hidden h-screen flex-col bg-gray-50 md:flex">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-3 sm:px-5 lg:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <Button variant="ghost" className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2" title="Към таблото" aria-label="Към таблото" onClick={() => navigate('/')}>
            <ChevronLeft className="w-5 h-5" /><span className="hidden lg:inline">Назад</span>
          </Button>
          <div className="flex flex-col">
            <input
              className="w-36 border-none bg-transparent text-base font-bold focus:ring-0 sm:w-48 sm:text-lg lg:w-64 lg:text-xl"
              value={presentation.title || ''}
              onChange={e => setPresentation({ ...presentation, title: e.target.value })}
            />
            {presentation.copied_from_author && <span className="px-1 text-[10px] text-gray-500">Копие от {presentation.copied_from_author}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          <div
            role="status"
            aria-live="polite"
            title={saveStatus === 'error' ? 'Грешка при запис — натисни „Запази“, за да опиташ пак.' : saveStatus === 'pending' ? 'Промените ще се запазят автоматично.' : saveStatus === 'saving' ? 'Запазване на промените.' : 'Всички промени са запазени.'}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold sm:text-xs ${saveStatus === 'error' ? 'bg-rose-50 text-rose-700' : saveStatus === 'pending' ? 'bg-amber-50 text-amber-700' : saveStatus === 'saving' ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}
          >
            {saveStatus === 'saving' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saveStatus === 'error' ? <XCircle className="h-3.5 w-3.5" /> : saveStatus === 'pending' ? <div className="h-2 w-2 rounded-full bg-amber-500" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>{saveStatus === 'error' ? 'Грешка при запис' : saveStatus === 'pending' ? 'Незапазени промени' : saveStatus === 'saving' ? 'Запазва се' : 'Запазено'}</span>
          </div>
          <Button 
            variant="secondary" 
            size="sm" 
            onClick={save}
            disabled={saveStatus === 'saving'}
            className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2"
            title="Запази"
            aria-label="Запази"
          >
            <Save className="w-4 h-4" />
            <span className="hidden lg:inline">Запази</span>
          </Button>
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2" title="AI Асистент" aria-label="AI Асистент" onClick={() => {
            setAiPrompt('');
            setAiSourceText('');
            setShowAiModal(true);
          }}>
            <Zap className="w-4 h-4" /><span className="hidden lg:inline">AI Асистент</span>
          </Button>
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 xl:hidden" title="Настройки на слайда" aria-label="Настройки на слайда" onClick={() => setShowSlideSettings(true)}><Settings className="w-4 h-4" /></Button>
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2" title="Преглед като ученик" aria-label="Преглед като ученик" onClick={() => { setPreviewIndex(activeSlideIndex); setShowStudentPreview(true); }}>
            <Eye className="w-4 h-4" /><span className="hidden lg:inline">Преглед</span>
          </Button>
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2" title="Проверки преди пускане" aria-label="Проверки преди пускане" onClick={reviewBeforeLaunch}>
            <CheckCircle2 className="w-4 h-4" /><span className="hidden lg:inline">Провери</span>
          </Button>
          <Button variant="primary" className="h-10 w-10 !px-0 !py-0 lg:h-auto lg:w-auto lg:!px-4 lg:!py-2" title="Пусни урока" aria-label="Пусни урока" onClick={() => navigate(`/host/${id}`)}>
            <Play className="w-4 h-4" /><span className="hidden lg:inline">Пусни</span>
          </Button>
        </div>
      </header>

      {/* AI Modal */}
      <AnimatePresence>
                {showAiModal && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-8"
                    >
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <Zap className="w-6 h-6 text-indigo-600" />
                          <h3 className="text-2xl font-bold">Генерирай цял урок</h3>
                        </div>
                        <Button variant="ghost" onClick={() => setShowAiModal(false)}><X className="w-5 h-5" /></Button>
                      </div>
                      <p className="text-gray-500 mb-6">Въведете тема и AI ще създаде последователност от 5-8 слайда за вас.</p>
                      
                      <div className="space-y-4 mb-6">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 uppercase mb-2 ml-1">Тема на урока</label>
                          <input 
                            type="text"
                            className="w-full p-4 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500"
                            placeholder="Напр. Слънчевата система за 4-ти клас..."
                            value={aiPrompt || ''}
                            onChange={e => setAiPrompt(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-400 uppercase mb-2 ml-1">Изходен текст (по желание)</label>
                          <textarea 
                            className="w-full h-32 p-4 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500"
                            placeholder="Поставете текст от учебник..."
                            value={aiSourceText || ''}
                            onChange={e => setAiSourceText(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="flex gap-3">
                        <Button variant="secondary" className="flex-1" onClick={() => setShowAiModal(false)}>Отказ</Button>
                        <Button variant="primary" className="flex-1" onClick={() => generateWithAI('full')} loading={isGenerating}>
                          Генерирай
                        </Button>
                      </div>
                    </motion.div>
                  </div>
                )}
      </AnimatePresence>

      {/* Add Slide Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-gray-100 flex justify-between items-center">
                <div className="flex gap-8">
                  {[
                    { id: 'new', label: '+ ДОБАВИ ЕКРАН' },
                    { id: 'existing', label: 'ИЗПОЛЗВАЙ СЪЩЕСТВУВАЩ' },
                    { id: 'import', label: 'ИМПОРТИРАНЕ' },
                    { id: 'ai', label: 'ИЗКУСТВЕН ИНТЕЛЕКТ' }
                  ].map(tab => (
                    <button 
                      key={tab.id}
                      onClick={() => {
                        setAddModalTab(tab.id as any);
                        if (tab.id === 'existing') fetchOtherPresentations();
                      }}
                      className={`font-bold pb-2 transition-all ${addModalTab === tab.id ? 'text-indigo-600 border-b-2 border-indigo-600' : 'text-gray-400 hover:text-gray-600'}`}
                    >
                      {tab.id === 'ai' && <Zap className="inline w-4 h-4 mr-1" />}
                      {tab.label}
                    </button>
                  ))}
                </div>
                <Button variant="ghost" onClick={() => setShowAddModal(false)}><X className="w-6 h-6" /></Button>
              </div>

              <div className="p-8 overflow-y-auto flex-1">
                {addModalTab === 'new' && (
                  <div className="space-y-8">
                    {slideCategories.map((cat, i) => (
                      <div key={i}>
                        <h4 className="text-sm font-bold text-gray-500 mb-4">{cat.title}</h4>
                        <div className="grid grid-cols-2 gap-4">
                          {cat.items.map((item, j) => (
                            <button 
                              key={j}
                              onClick={() => {
                                addSlide(item.type as SlideType);
                                setShowAddModal(false);
                              }}
                              className="flex items-center gap-4 p-4 rounded-xl border border-gray-100 hover:border-indigo-200 hover:bg-indigo-50 transition-all text-left group"
                            >
                              <div className={`w-12 h-12 rounded-xl ${item.color} flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform`}>
                                <item.icon className="w-6 h-6" />
                              </div>
                              <span className="font-bold text-gray-700">{item.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {addModalTab === 'existing' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8 h-full">
                    <div className="border-r border-gray-100 pr-8 overflow-y-auto">
                      <h4 className="text-sm font-bold text-gray-500 mb-4 uppercase">Изберете презентация</h4>
                      <div className="space-y-2">
                        {otherPresentations.map(p => (
                          <button 
                            key={p.id}
                            onClick={() => {
                              setSelectedPresentationId(p.id);
                              fetchSlidesForPresentation(p.id);
                            }}
                            className={`w-full text-left p-4 rounded-xl border transition-all ${selectedPresentationId === p.id ? 'border-indigo-600 bg-indigo-50 font-bold' : 'border-gray-100 hover:bg-gray-50'}`}
                          >
                            {p.title}
                          </button>
                        ))}
                        {otherPresentations.length === 0 && <p className="text-gray-400 italic">Няма други презентации.</p>}
                      </div>
                    </div>
                    <div className="overflow-y-auto">
                      <h4 className="text-sm font-bold text-gray-500 mb-4 uppercase">Изберете слайд</h4>
                      <div className="grid grid-cols-1 gap-4">
                        {selectedPresentationSlides.map((slide, idx) => (
                          <div 
                            key={idx}
                            onClick={() => {
                              if (presentation) {
                                setPresentation({
                                  ...presentation,
                                  slides: [...presentation.slides, { ...slide, id: nanoid(10) }]
                                });
                                setShowAddModal(false);
                              }
                            }}
                            className="aspect-video bg-gray-50 rounded-xl border-2 border-gray-100 p-4 cursor-pointer hover:border-indigo-600 transition-all"
                          >
                            <div className="text-[10px] font-black text-gray-300 uppercase mb-1">{slide.type}</div>
                            <div className="font-bold text-gray-700">{slide.content.title}</div>
                          </div>
                        ))}
                        {!selectedPresentationId && <p className="text-gray-400 italic">Изберете презентация отляво.</p>}
                      </div>
                    </div>
                  </div>
                )}

                {addModalTab === 'import' && (
                  <div className="flex flex-col items-center justify-center h-full py-12">
                    <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-600 mb-6">
                      <Download className="w-10 h-10" />
                    </div>
                    <h3 className="text-2xl font-bold mb-2">Импортиране на слайдове</h3>
                    <p className="text-gray-500 mb-8 text-center max-w-md">Качете JSON файл с презентация или слайдове, за да ги добавите към текущия урок.</p>
                    <label className="cursor-pointer">
                      <div className="px-5 py-2.5 rounded-xl font-semibold transition-all flex items-center justify-center gap-2 bg-indigo-500 text-white hover:bg-indigo-600 shadow-lg shadow-indigo-100 active:scale-95">
                        Избери файл
                      </div>
                      <input type="file" className="hidden" accept=".json" onChange={importSlides} />
                    </label>
                  </div>
                )}

                {addModalTab === 'ai' && (
                  <div className="max-w-2xl mx-auto py-8">
                    <div className="flex items-center gap-4 mb-8">
                      <div className="w-16 h-16 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-xl">
                        <Zap className="w-8 h-8" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-bold">Добави слайдове с AI</h3>
                        <p className="text-gray-500 text-sm">Опишете темата или поставете текст, за да генерирате нови слайдове към този урок.</p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-400 uppercase mb-2 ml-1">Какъв слайд искате?</label>
                        <input 
                          type="text"
                          className="w-full p-4 border-2 border-gray-100 rounded-xl focus:border-indigo-500 focus:ring-0 text-lg"
                          placeholder="Напр. Обясни фотосинтезата, Създай въпрос за..."
                          value={aiPrompt || ''}
                          onChange={e => setAiPrompt(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-400 uppercase mb-2 ml-1">Изходен текст (по желание)</label>
                        <textarea 
                          className="w-full h-48 p-4 border-2 border-gray-100 rounded-xl focus:border-indigo-500 focus:ring-0 text-base"
                          placeholder="Поставете тук текста, от който искате да се генерира слайда..."
                          value={aiSourceText || ''}
                          onChange={e => setAiSourceText(e.target.value)}
                        />
                      </div>
                    </div>

                    <Button 
                      variant="primary" 
                      className="w-full h-16 text-xl shadow-xl shadow-indigo-100 mt-8" 
                      onClick={() => generateWithAI('single')} 
                      loading={isGenerating}
                    >
                      Генерирай 1 слайд
                    </Button>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar */}
        <div className="flex w-72 flex-col border-r border-slate-200 bg-slate-50">
          <div className="border-b border-slate-200 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-black text-slate-800">Слайдове</h2>
              <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">{presentation.slides.length}</span>
            </div>
            <Button variant="primary" className="w-full rounded-xl py-3 shadow-md shadow-indigo-100" onClick={() => setShowAddModal(true)}>
              <Plus className="h-5 w-5" /> Добави слайд
            </Button>
          </div>
          
          <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-4">
            {presentation.slides.map((slide, idx) => (
              <div key={slide.id || idx} className="group relative">
                <motion.div 
                  whileHover={{ scale: 1.02 }}
                  onClick={() => setActiveSlideIndex(idx)}
                  role="button"
                  tabIndex={0}
                  aria-current={activeSlideIndex === idx ? 'true' : undefined}
                  aria-label={`Слайд ${idx + 1}: ${slide.content.title || slideTypeLabels[slide.type] || 'Без заглавие'}`}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setActiveSlideIndex(idx);
                    }
                  }}
                  className={`relative aspect-video cursor-pointer overflow-hidden rounded-xl border-2 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${activeSlideIndex === idx ? 'border-indigo-500 bg-indigo-50 shadow-md' : 'border-white bg-white hover:border-indigo-200'}`}
                >
                  <div className="absolute top-2 left-2 z-10 w-6 h-6 bg-white/90 backdrop-blur rounded-lg flex items-center justify-center text-[10px] font-black shadow-sm text-indigo-600">
                    {idx + 1}
                  </div>
                  <div 
                    className="w-full h-full flex flex-col p-3"
                    style={{ backgroundColor: slide.content.backgroundColor || '#ffffff' }}
                  >
                    <div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-indigo-500">{slideTypeLabels[slide.type] || 'Слайд'}</div>
                    <div className="line-clamp-2 text-xs font-bold leading-tight text-slate-800 sm:text-sm">
                      {slide.content.title || 'Без заглавие'}
                    </div>
                    {Number(slide.points) > 0 && <span className="mt-1 text-[10px] font-semibold text-slate-500">{slide.points} т.</span>}
                    <div className="mt-auto flex justify-end opacity-20 text-indigo-400">
                      {slide.type === 'text-image' && <ImageIcon className="w-4 h-4" />}
                      {slide.type === 'quiz-single' && <CheckSquare className="w-4 h-4" />}
                      {slide.type === 'whiteboard' && <Palette className="w-4 h-4" />}
                    </div>
                  </div>
                </motion.div>
                
                {/* Reorder Controls */}
                <div className="absolute right-2 top-2 z-20 flex gap-1 opacity-100">
                  <button 
                    disabled={idx === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      const newSlides = [...presentation.slides];
                      [newSlides[idx], newSlides[idx - 1]] = [newSlides[idx - 1], newSlides[idx]];
                      setPresentation({ ...presentation, slides: newSlides });
                      setActiveSlideIndex(idx - 1);
                    }}
                    title={idx === 0 ? 'Първи слайд' : 'Премести слайда нагоре'}
                    aria-label={idx === 0 ? 'Първи слайд' : `Премести слайд ${idx + 1} нагоре`}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 bg-white/95 text-gray-500 shadow-sm hover:text-indigo-600 disabled:opacity-30"
                  >
                    <ChevronLeft className="w-3 h-3 rotate-90" />
                  </button>
                  <button 
                    disabled={idx === presentation.slides.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      const newSlides = [...presentation.slides];
                      [newSlides[idx], newSlides[idx + 1]] = [newSlides[idx + 1], newSlides[idx]];
                      setPresentation({ ...presentation, slides: newSlides });
                      setActiveSlideIndex(idx + 1);
                    }}
                    title={idx === presentation.slides.length - 1 ? 'Последен слайд' : 'Премести слайда надолу'}
                    aria-label={idx === presentation.slides.length - 1 ? 'Последен слайд' : `Премести слайд ${idx + 1} надолу`}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-200 bg-white/95 text-gray-500 shadow-sm hover:text-indigo-600 disabled:opacity-30"
                  >
                    <ChevronLeft className="w-3 h-3 -rotate-90" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          
          <div className="p-4 border-t border-gray-100">
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">Оформление</p>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-2">Общ Фон (URL)</label>
                <input 
                  className="w-full p-2 text-xs border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-500"
                  placeholder="https://..."
                  value={presentation.globalBackgroundImage || ''}
                  onChange={e => setPresentation({ ...presentation, globalBackgroundImage: e.target.value })}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Main Editor Area */}
        <main className="relative flex-1 overflow-y-auto bg-slate-100/50 p-4 lg:p-12">
          {presentation.globalBackgroundImage && (
            <div 
              className="absolute inset-0 opacity-10 pointer-events-none"
              style={{ backgroundImage: `url(${presentation.globalBackgroundImage})`, backgroundSize: 'cover' }}
            />
          )}
          {activeSlide ? (
            <div className="max-w-3xl mx-auto relative z-10">
              <Card 
                className="min-h-[400px] flex flex-col p-12 overflow-hidden transition-colors border-white shadow-2xl shadow-slate-200/50 relative"
                style={{ backgroundColor: activeSlide.content.backgroundColor || '#ffffff' }}
              >
                {presentation.globalBackgroundImage && (
                  <div 
                    className="absolute inset-0 opacity-10 pointer-events-none"
                    style={{ backgroundImage: `url(${presentation.globalBackgroundImage})`, backgroundSize: 'cover' }}
                  />
                )}
                <div className="flex justify-between items-start mb-8 relative z-10">
                  <div className="flex-1 mr-8">
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-[10px] font-bold text-gray-400 uppercase">Заглавие</label>
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-gray-400">Цвят:</span>
                          <input 
                            type="color" 
                            className="w-6 h-6 rounded border-none p-0 bg-transparent cursor-pointer"
                            value={activeSlide.content.titleColor || '#000000'}
                            onChange={e => updateContent({ titleColor: e.target.value })}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-gray-400">Размер:</span>
                          <input 
                            type="range" min="20" max="100" className="w-20 h-1 accent-indigo-600"
                            value={activeSlide.content.titleSize || 40}
                            onChange={e => updateContent({ titleSize: parseInt(e.target.value) })}
                          />
                        </div>
                        <div className="flex items-center gap-2 border-l border-gray-100 pl-4">
                          <span className="text-[10px] text-gray-400">Фон:</span>
                          <input 
                            type="color" 
                            className="w-6 h-6 rounded border-none p-0 bg-transparent cursor-pointer"
                            value={activeSlide.content.backgroundColor || '#ffffff'}
                            onChange={e => updateContent({ backgroundColor: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                    <input 
                      className="font-bold w-full border-none focus:ring-0 p-0 leading-tight bg-transparent"
                      style={{ 
                        fontSize: `${activeSlide.content.titleSize || 40}px`,
                        color: activeSlide.content.titleColor || '#000000'
                      }}
                      placeholder="Заглавие на слайда"
                      value={activeSlide.content.title || ''}
                      onChange={e => updateContent({ title: e.target.value })}
                    />
                  </div>

                </div>


                
                {activeSlide.type === 'title' && (
                  <div className="flex-1 flex items-center justify-center">
                    <p className="text-gray-400 italic">Този слайд съдържа само голямо заглавие.</p>
                  </div>
                )}

                {activeSlide.type === 'text-image' && (
                  <div className="flex flex-col gap-6">
                    <div className="p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
                      <label className="text-[10px] font-bold text-indigo-400 uppercase block mb-3">Оформление на екрана</label>
                      <div className="grid grid-cols-5 gap-2">
                        {[
                          { id: 'left', label: 'Ляво', icon: ChevronLeft },
                          { id: 'right', label: 'Дясно', icon: ChevronRight },
                          { id: 'top', label: 'Горе', icon: ChevronUp },
                          { id: 'bottom', label: 'Долу', icon: ChevronDown },
                          { id: 'full', label: 'Текст', icon: Type }
                        ].map(l => (
                          <button 
                            key={l.id}
                            onClick={() => updateContent({ layout: l.id })}
                            className={`flex flex-col items-center gap-1 p-2 rounded-lg border-2 transition-all ${activeSlide.content.layout === l.id ? 'border-indigo-600 bg-white shadow-sm' : 'border-transparent hover:bg-white/50'}`}
                          >
                            <l.icon className="w-4 h-4 text-indigo-600" />
                            <span className="text-[8px] font-bold uppercase">{l.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between items-center mb-2">
                        <label className="text-[10px] font-bold text-gray-400 uppercase">Текст</label>
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-gray-400">Цвят:</span>
                            <input 
                              type="color" 
                              className="w-6 h-6 rounded border-none p-0 bg-transparent cursor-pointer"
                              value={activeSlide.content.bodyColor || '#4b5563'}
                              onChange={e => updateContent({ bodyColor: e.target.value })}
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-gray-400">Размер:</span>
                            <input 
                              type="range" min="12" max="48" className="w-20 h-1 accent-indigo-600"
                              value={activeSlide.content.bodySize || 20}
                              onChange={e => updateContent({ bodySize: parseInt(e.target.value) })}
                            />
                          </div>
                        </div>
                      </div>
                      <textarea 
                        className="w-full border-none focus:ring-0 p-0 resize-none bg-transparent"
                        style={{ 
                          fontSize: `${activeSlide.content.bodySize || 20}px`,
                          color: activeSlide.content.bodyColor || '#4b5563'
                        }}
                        placeholder="Вашият текст тук..."
                        value={activeSlide.content.body || ''}
                        onChange={e => updateContent({ body: e.target.value })}
                      />
                    </div>
                    {activeSlide.content.layout !== 'full' && (
                      <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                        <div className="flex justify-between items-center mb-2">
                          <label className="text-xs font-bold text-gray-500">Снимка</label>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-gray-400">Мащаб:</span>
                            <input 
                              type="range" min="10" max="100" className="w-20 h-1 accent-indigo-600"
                              value={activeSlide.content.imageScale || 100}
                              onChange={e => updateContent({ imageScale: parseInt(e.target.value) })}
                            />
                          </div>
                        </div>
                        <input 
                          className="w-full p-2 border border-gray-200 rounded-lg text-xs"
                          placeholder="URL на снимка"
                          value={activeSlide.content.imageUrl || ''}
                          onChange={e => updateContent({ imageUrl: e.target.value })}
                        />
                        {activeSlide.content.imageUrl && (
                          <div className="mt-4 flex justify-center">
                            <img 
                              src={activeSlide.content.imageUrl} 
                              style={{ width: `${activeSlide.content.imageScale || 100}%` }}
                              className="object-contain rounded-lg" 
                              alt="Preview" 
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeSlide.type === 'video' && (
                  <div className="flex flex-col gap-6">
                    <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                      <label className="block text-xs font-bold text-gray-500 mb-2">URL на видео (YouTube/MP4)</label>
                      <input 
                        className="w-full p-2 border border-gray-200 rounded-lg"
                        placeholder="https://www.youtube.com/watch?v=..."
                        value={activeSlide.content.videoUrl || ''}
                        onChange={e => updateContent({ videoUrl: e.target.value })}
                      />
                    </div>
                    {activeSlide.content.videoUrl && (
                      <div className="w-full aspect-video rounded-xl overflow-hidden shadow-lg bg-black">
                        {activeSlide.content.videoUrl.includes('youtube.com') || activeSlide.content.videoUrl.includes('youtu.be') ? (
                          <iframe 
                            className="w-full h-full"
                            src={getYouTubeEmbedUrl(activeSlide.content.videoUrl)}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        ) : (
                          <video src={activeSlide.content.videoUrl} controls className="w-full h-full" />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(activeSlide.type === 'quiz-single' || activeSlide.type === 'quiz-multi') && (
                  <div className="flex flex-col gap-4">
                    {activeSlide.content.options?.map((opt, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <button 
                          onClick={() => {
                            const newOpts = [...(activeSlide.content.options || [])];
                            if (activeSlide.type === 'quiz-single') {
                              newOpts.forEach((o, i) => o.isCorrect = i === idx);
                            } else {
                              newOpts[idx].isCorrect = !newOpts[idx].isCorrect;
                            }
                            updateContent({ options: newOpts });
                          }}
                          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-colors ${opt.isCorrect ? 'bg-green-500 text-white' : 'bg-gray-100 text-gray-400'}`}
                        >
                          {opt.isCorrect ? <CheckCircle2 className="w-4 h-4" /> : String.fromCharCode(65 + idx)}
                        </button>
                        <input 
                          className="flex-1 p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-500"
                          value={opt.text || ''}
                          onChange={e => {
                            const newOpts = [...(activeSlide.content.options || [])];
                            newOpts[idx].text = e.target.value;
                            updateContent({ options: newOpts });
                          }}
                        />
                        <Button variant="ghost" onClick={() => {
                          const newOpts = activeSlide.content.options?.filter((_, i) => i !== idx);
                          updateContent({ options: newOpts });
                        }}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                    <Button variant="secondary" onClick={() => updateContent({ options: [...(activeSlide.content.options || []), { text: 'Нова опция', isCorrect: false }] })}>
                      + Добави опция
                    </Button>
                  </div>
                )}

                {activeSlide.type === 'boolean' && (
                  <div className="flex flex-col gap-6">
                    <div className="grid grid-cols-2 gap-4">
                      {activeSlide.content.options?.map((opt, i) => (
                        <button 
                          key={i} 
                          onClick={() => {
                            const newOpts = activeSlide.content.options?.map((o, idx) => ({
                              ...o,
                              isCorrect: idx === i
                            }));
                            updateContent({ options: newOpts });
                          }}
                          className={`p-8 rounded-3xl border-4 transition-all flex flex-col items-center gap-4 ${opt.isCorrect ? 'border-green-500 bg-green-50' : 'border-gray-100 hover:border-gray-200'}`}
                        >
                          <div className={`w-12 h-12 rounded-full flex items-center justify-center ${opt.isCorrect ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-400'}`}>
                            <CheckCircle2 className="w-6 h-6" />
                          </div>
                          <span className="text-xl font-black">{opt.text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {activeSlide.type === 'hotspot' && (
                  <div className="flex flex-col gap-6">
                    <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                      <label className="text-xs font-bold text-gray-500 block mb-2">Изображение за посочване</label>
                      <input 
                        className="w-full p-2 border border-gray-200 rounded-lg text-xs"
                        placeholder="URL на снимка"
                        value={activeSlide.content.imageUrl || ''}
                        onChange={e => updateContent({ imageUrl: e.target.value })}
                      />
                    </div>
                    {activeSlide.content.imageUrl && (
                      <div className="relative aspect-video bg-black rounded-2xl overflow-hidden group">
                        <img src={activeSlide.content.imageUrl} className="w-full h-full object-contain opacity-80" alt="Hotspot" />
                        <div 
                          className="absolute border-4 border-indigo-500 bg-indigo-500/30 rounded-full cursor-move shadow-[0_0_20px_rgba(99,102,241,0.5)]"
                          style={{
                            left: `${activeSlide.content.hotspot?.x || 50}%`,
                            top: `${activeSlide.content.hotspot?.y || 50}%`,
                            width: `${(activeSlide.content.hotspot?.radius || 10) * 2}%`,
                            height: `${(activeSlide.content.hotspot?.radius || 10) * 2}%`,
                            transform: 'translate(-50%, -50%)'
                          }}
                          onMouseDown={(e) => {
                            const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                            if (!rect) return;
                            const onMouseMove = (moveEvent: MouseEvent) => {
                              const x = Math.max(0, Math.min(100, ((moveEvent.clientX - rect.left) / rect.width) * 100));
                              const y = Math.max(0, Math.min(100, ((moveEvent.clientY - rect.top) / rect.height) * 100));
                              updateContent({ hotspot: { ...activeSlide.content.hotspot!, x, y } });
                            };
                            const onMouseUp = () => {
                              window.removeEventListener('mousemove', onMouseMove);
                              window.removeEventListener('mouseup', onMouseUp);
                            };
                            window.addEventListener('mousemove', onMouseMove);
                            window.addEventListener('mouseup', onMouseUp);
                          }}
                        >
                          {/* Resize Handle */}
                          <div 
                            className="absolute bottom-0 right-0 w-6 h-6 bg-white rounded-full border-2 border-indigo-500 cursor-nwse-resize flex items-center justify-center shadow-lg"
                            style={{ transform: 'translate(30%, 30%)' }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
                              if (!rect) return;
                              const startX = activeSlide.content.hotspot?.x || 50;
                              const startY = activeSlide.content.hotspot?.y || 50;
                              const onMouseMove = (moveEvent: MouseEvent) => {
                                const currentX = ((moveEvent.clientX - rect.left) / rect.width) * 100;
                                const currentY = ((moveEvent.clientY - rect.top) / rect.height) * 100;
                                const dist = Math.sqrt(Math.pow(currentX - startX, 2) + Math.pow(currentY - startY, 2));
                                updateContent({ hotspot: { ...activeSlide.content.hotspot!, radius: Math.max(2, Math.min(40, dist)) } });
                              };
                              const onMouseUp = () => {
                                window.removeEventListener('mousemove', onMouseMove);
                                window.removeEventListener('mouseup', onMouseUp);
                              };
                              window.addEventListener('mousemove', onMouseMove);
                              window.addEventListener('mouseup', onMouseUp);
                            }}
                          >
                            <div className="w-1 h-1 bg-indigo-500 rounded-full" />
                          </div>
                        </div>
                        <div className="absolute bottom-4 left-4 right-4 bg-black/60 backdrop-blur p-3 rounded-xl text-white text-xs flex justify-between items-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span>Влачете кръга, за да определите вярната област</span>
                          <div className="flex items-center gap-2">
                            <span>Размер:</span>
                            <input 
                              type="range" min="2" max="30" 
                              value={activeSlide.content.hotspot?.radius || 10}
                              onChange={e => updateContent({ hotspot: { ...activeSlide.content.hotspot!, radius: parseInt(e.target.value) } })}
                              className="w-24 accent-indigo-500"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeSlide.type === 'open-question' && (
                  <div className="flex flex-col gap-4">
                    <p className="text-gray-400 italic">Кратък отговор: въвеждаш очакван отговор и системата сравнява автоматично.</p>
                    <input 
                      className="w-full p-3 border border-gray-200 rounded-xl"
                      placeholder="Очакван отговор (може и няколко на нов ред)..."
                      value={activeSlide.content.expectedAnswer || ''}
                      onChange={e => updateContent({ expectedAnswer: e.target.value })}
                    />
                    <input 
                      className="w-full p-3 border border-gray-200 rounded-xl"
                      placeholder="Подсказка (Placeholder)..."
                      value={activeSlide.content.placeholder || ''}
                      onChange={e => updateContent({ placeholder: e.target.value })}
                    />
                  </div>
                )}

                {activeSlide.type === 'free-response' && (
                  <div className="flex flex-col gap-4">
                    <p className="text-gray-400 italic">Свободен отговор: учениците пишат творчески текст без автоматично точкуване.</p>
                    <input 
                      className="w-full p-3 border border-gray-200 rounded-xl"
                      placeholder="Подсказка (Placeholder)..."
                      value={activeSlide.content.placeholder || ''}
                      onChange={e => updateContent({ placeholder: e.target.value })}
                    />
                  </div>
                )}

                {activeSlide.type === 'whiteboard' && (
                  <div className="flex flex-col gap-4">
                    <p className="text-gray-400 italic">Бяла дъска: учениците рисуват свободно. Рисунките са временни (само за сесията).</p>
                    <input
                      className="w-full p-3 border border-gray-200 rounded-xl"
                      placeholder="URL на фоново изображение (по избор)..."
                      value={activeSlide.content.imageUrl || ''}
                      onChange={e => updateContent({ imageUrl: e.target.value })}
                    />
                    {activeSlide.content.imageUrl && (
                      <div className="relative aspect-video bg-gray-100 rounded-xl overflow-hidden border border-gray-200">
                        <img src={activeSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-cover opacity-50" alt="Whiteboard BG" />
                        <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-gray-500 uppercase tracking-widest">
                          Преглед на фона за рисуване
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeSlide.type === 'labeling' && (
                  <div className="flex flex-col gap-6">
                    <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                      <label className="block text-xs font-bold text-gray-500 mb-2">URL на фоново изображение</label>
                      <input 
                        className="w-full p-2 border border-gray-200 rounded-lg"
                        placeholder="https://example.com/diagram.jpg"
                        value={activeSlide.content.imageUrl || ''}
                        onChange={e => updateContent({ imageUrl: e.target.value })}
                      />
                    </div>
                    <div className="space-y-3">
                      <label className="block text-xs font-bold text-gray-500 uppercase">Етикети и Зони за поставяне</label>
                      <p className="text-xs text-gray-400 mb-2">Поставете етикетите върху изображението. Тези позиции ще станат "зони за поставяне" за учениците.</p>
                      <p className="text-[11px] text-indigo-500 mb-2">Напасване към мрежа: 2% (по-лесно позициониране)</p>
                      <div className="relative aspect-video bg-gray-100 rounded-xl overflow-hidden border border-gray-200 mb-4">
                        {activeSlide.content.imageUrl && (
                          <img src={activeSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-cover opacity-50" alt="BG" />
                        )}
                        <div className="absolute inset-0" id="label-editor-container">
                          {activeSlide.content.labels?.map((label, idx) => (
                            <motion.div
                              key={label.id}
                              drag
                              dragMomentum={false}
                              onDragEnd={(_, info) => {
                                const container = document.getElementById('label-editor-container');
                                if (container) {
                                  const rect = container.getBoundingClientRect();
                                  const rawX = Math.max(0, Math.min(100, ((info.point.x - rect.left) / rect.width) * 100));
                                  const rawY = Math.max(0, Math.min(100, ((info.point.y - rect.top) / rect.height) * 100));
                                  const snap = (value: number, step = 2) => Math.round(value / step) * step;
                                  const x = snap(rawX);
                                  const y = snap(rawY);
                                  const newLabels = [...(activeSlide.content.labels || [])];
                                  newLabels[idx] = { ...newLabels[idx], x, y };
                                  updateContent({ labels: newLabels });
                                }
                              }}
                              className="absolute cursor-move bg-white px-3 py-1 rounded shadow-md border-2 border-indigo-500 text-xs font-bold text-indigo-600 min-w-[80px] text-center"
                              style={{ left: `${label.x}%`, top: `${label.y}%`, transform: 'translate(-50%, -50%)' }}
                            >
                              {label.text}
                            </motion.div>
                          ))}
                        </div>
                      </div>
                      {activeSlide.content.labels?.map((label, idx) => (
                        <div key={label.id} className="flex gap-2">
                          <input 
                            className="flex-1 p-2 border border-gray-200 rounded-lg"
                            value={label.text || ''}
                            onChange={e => {
                              const newLabels = [...(activeSlide.content.labels || [])];
                              newLabels[idx].text = e.target.value;
                              updateContent({ labels: newLabels });
                            }}
                          />
                          <Button variant="ghost" onClick={() => {
                            const newLabels = activeSlide.content.labels?.filter((_, i) => i !== idx);
                            updateContent({ labels: newLabels });
                          }}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                      <Button variant="secondary" onClick={() => updateContent({ 
                        labels: [...(activeSlide.content.labels || []), { id: nanoid(5), text: 'Нов етикет', x: 50, y: 50 }] 
                      })}>
                        + Добави етикет
                      </Button>
                    </div>
                  </div>
                )}

                {activeSlide.type === 'matching' && (
                  <div className="flex flex-col gap-6">
                    <div className="space-y-4">
                      <label className="block text-xs font-bold text-gray-500 uppercase">Двойки за свързване</label>
                      <p className="text-xs text-gray-400">Добавете двойки от елементи. Учениците ще трябва да ги свържат правилно.</p>
                      
                      <div className="space-y-3">
                        {activeSlide.content.pairs?.map((pair, idx) => (
                          <div key={pair.id} className="flex gap-3 items-center bg-gray-50 p-3 rounded-xl border border-gray-100">
                            <div className="flex-1 space-y-2">
                              <input 
                                className="w-full p-2 border border-gray-200 rounded-lg text-sm"
                                placeholder="Ляв елемент"
                                value={pair.left || ''}
                                onChange={e => {
                                  const newPairs = [...(activeSlide.content.pairs || [])];
                                  newPairs[idx].left = e.target.value;
                                  updateContent({ pairs: newPairs });
                                }}
                              />
                              <input 
                                className="w-full p-2 border border-gray-200 rounded-lg text-sm"
                                placeholder="Десен елемент"
                                value={pair.right || ''}
                                onChange={e => {
                                  const newPairs = [...(activeSlide.content.pairs || [])];
                                  newPairs[idx].right = e.target.value;
                                  updateContent({ pairs: newPairs });
                                }}
                              />
                            </div>
                            <Button variant="ghost" className="text-red-500" onClick={() => {
                              const newPairs = activeSlide.content.pairs?.filter((_, i) => i !== idx);
                              updateContent({ pairs: newPairs });
                            }}>
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                      
                      <Button variant="secondary" className="w-full" onClick={() => {
                        const newPairs = [...(activeSlide.content.pairs || []), { id: nanoid(), left: '', right: '' }];
                        updateContent({ pairs: newPairs });
                      }}>
                        + Добави двойка
                      </Button>
                    </div>
                  </div>
                )}

                {activeSlide.type === 'ordering' && (
                  <div className="flex flex-col gap-4">
                    <label className="block text-xs font-bold text-gray-500 uppercase">Елементи за подреждане (правилен ред)</label>
                    <p className="text-xs text-gray-400">Учениците ще трябва да подредят елементите в точно този ред.</p>
                    <div className="space-y-2">
                      {(activeSlide.content.orderingItems || []).map((item, idx) => (
                        <div key={item.id} className="flex items-center gap-2 bg-gray-50 p-2 rounded-xl border border-gray-100">
                          <span className="text-xs font-black text-gray-400 w-6 text-center">{idx + 1}</span>
                          <input
                            className="flex-1 p-2 border border-gray-200 rounded-lg text-sm"
                            value={item.text}
                            onChange={e => {
                              const next = [...(activeSlide.content.orderingItems || [])];
                              next[idx] = { ...next[idx], text: e.target.value };
                              updateContent({ orderingItems: next });
                            }}
                          />
                          <Button variant="ghost" onClick={() => {
                            const next = (activeSlide.content.orderingItems || []).filter((_, i) => i !== idx);
                            updateContent({ orderingItems: next });
                          }}><Trash2 className="w-4 h-4" /></Button>
                        </div>
                      ))}
                    </div>
                    <Button variant="secondary" onClick={() => {
                      const next = [...(activeSlide.content.orderingItems || []), { id: nanoid(), text: 'Нов елемент' }];
                      updateContent({ orderingItems: next });
                    }}>+ Добави елемент</Button>
                  </div>
                )}

                {activeSlide.type === 'categorization' && (
                  <div className="flex flex-col gap-5">
                    <label className="block text-xs font-bold text-gray-500 uppercase">Категории и елементи</label>
                    <div className="space-y-2">
                      <p className="text-xs text-gray-400">Категории</p>
                      {(activeSlide.content.categories || []).map((cat, idx) => (
                        <div key={idx} className="flex gap-2">
                          <input className="flex-1 p-2 border border-gray-200 rounded-lg text-sm" value={cat}
                            onChange={e => {
                              const next = [...(activeSlide.content.categories || [])];
                              const oldCat = next[idx];
                              next[idx] = e.target.value;
                              const items = (activeSlide.content.categoryItems || []).map(it => it.category === oldCat ? { ...it, category: e.target.value } : it);
                              updateContent({ categories: next, categoryItems: items });
                            }}
                          />
                          <Button variant="ghost" onClick={() => {
                            const removeCat = (activeSlide.content.categories || [])[idx];
                            const cats = (activeSlide.content.categories || []).filter((_, i) => i !== idx);
                            const items = (activeSlide.content.categoryItems || []).filter(it => it.category !== removeCat);
                            updateContent({ categories: cats, categoryItems: items });
                          }}><Trash2 className="w-4 h-4" /></Button>
                        </div>
                      ))}
                      <Button variant="secondary" onClick={() => updateContent({ categories: [...(activeSlide.content.categories || []), `Категория ${(activeSlide.content.categories || []).length + 1}`] })}>+ Добави категория</Button>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs text-gray-400">Елементи и правилна категория</p>
                      {(activeSlide.content.categoryItems || []).map((item, idx) => (
                        <div key={item.id} className="grid grid-cols-12 gap-2">
                          <input className="col-span-7 p-2 border border-gray-200 rounded-lg text-sm" value={item.text}
                            onChange={e => {
                              const next = [...(activeSlide.content.categoryItems || [])];
                              next[idx] = { ...next[idx], text: e.target.value };
                              updateContent({ categoryItems: next });
                            }}
                          />
                          <select className="col-span-4 p-2 border border-gray-200 rounded-lg text-sm" value={item.category}
                            onChange={e => {
                              const next = [...(activeSlide.content.categoryItems || [])];
                              next[idx] = { ...next[idx], category: e.target.value };
                              updateContent({ categoryItems: next });
                            }}>
                            {(activeSlide.content.categories || []).map(cat => <option key={cat} value={cat}>{cat}</option>)}
                          </select>
                          <Button variant="ghost" className="col-span-1" onClick={() => {
                            const next = (activeSlide.content.categoryItems || []).filter((_, i) => i !== idx);
                            updateContent({ categoryItems: next });
                          }}><Trash2 className="w-4 h-4" /></Button>
                        </div>
                      ))}
                      <Button variant="secondary" onClick={() => {
                        const fallback = (activeSlide.content.categories || [])[0] || 'Категория 1';
                        const next = [...(activeSlide.content.categoryItems || []), { id: nanoid(), text: 'Нов елемент', category: fallback }];
                        updateContent({ categoryItems: next });
                      }}>+ Добави елемент</Button>
                    </div>
                  </div>
                )}


              </Card>
              <div className="mt-8 flex justify-end">
                <Button variant="danger" onClick={() => {
                  const slide = presentation.slides[activeSlideIndex];
                  if (!slide) return;
                  setDeletedSlideHistory([...deletedSlideHistory, { slide, index: activeSlideIndex, previousActiveIndex: activeSlideIndex }]);
                  const newSlides = presentation.slides.filter((_, i) => i !== activeSlideIndex);
                  setPresentation({ ...presentation, slides: newSlides });
                  setActiveSlideIndex(Math.max(0, activeSlideIndex - 1));
                }}>
                  Изтрий слайд
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-gray-400">
              <Layout className="w-16 h-16 mb-4 opacity-20" />
              <p>Изберете или добавете слайд, за да започнете.</p>
            </div>
          )}
        </main>
        {activeSlide && (
          <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4 xl:block">
            <div className="mb-4 flex items-center gap-2 text-slate-900"><Settings className="h-4 w-4 text-indigo-600" /><h2 className="text-sm font-black">Настройки на слайда</h2></div>
            <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">{slideTypeLabels[activeSlide.type] || 'Слайд'} · {activeSlideIndex + 1} от {presentation.slides.length}</p>
            {activeSlide.points !== undefined && <label className="mb-4 grid gap-1 text-xs font-bold text-slate-700">Точки<input type="number" min="0" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" value={activeSlide.points} onChange={e => updateSlide({ points: Number(e.target.value) })} /></label>}
            <label className="mb-4 grid gap-1 text-xs font-bold text-slate-700">Учебна цел<input className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" value={activeSlide.content.learningGoal || ''} placeholder="Какво ще научат?" onChange={e => updateContent({ learningGoal: e.target.value })} /></label>
            <label className="mb-4 grid gap-1 text-xs font-bold text-slate-700">Критерии за успех<textarea className="min-h-20 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" value={activeSlide.content.successCriteria || ''} placeholder="Как ще разберат, че са успели?" onChange={e => updateContent({ successCriteria: e.target.value })} /></label>
            {['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(activeSlide.type) && <label className="mb-4 grid gap-1 text-xs font-bold text-slate-700">Подсказка при грешен отговор<textarea className="min-h-20 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" value={activeSlide.content.hint || ''} placeholder="Кратка насока без готово решение" onChange={e => updateContent({ hint: e.target.value })} /></label>}
            <label className="mb-2 grid gap-1 text-xs font-bold text-slate-700">Време за отговор (сек.)<input type="number" min="0" max="120" className="rounded-lg border border-slate-200 px-3 py-2 text-sm" value={activeSlide.duration || 0} onChange={e => updateSlide({ duration: Number(e.target.value) })} /></label>
            <p className="text-[11px] text-slate-500">0 означава без ограничение.</p>
          </aside>
        )}
      </div>
    </div>
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-5 md:hidden">
      <div className="w-full max-w-sm rounded-3xl border border-gray-100 bg-white p-6 text-center shadow-xl">
        <Monitor className="mx-auto mb-4 h-10 w-10 text-indigo-600" />
        <h1 className="text-xl font-black text-gray-900">Редактиране на урок</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">Редакторът е предназначен за таблет и компютър. На телефона можеш да разглеждаш библиотеката и да провеждаш урок.</p>
        <Button className="mt-6 w-full" onClick={() => navigate('/')}>
          <ChevronLeft className="h-4 w-4" /> Към таблото
        </Button>
      </div>
    </div>

    {deletedSlideHistory.length > 0 && (
      <div role="status" className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl">
        <span>Слайдът е изтрит</span>
        <button className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-indigo-100 hover:bg-white/25" onClick={undoDeleteSlide}><Undo2 className="h-4 w-4" />Отмени</button>
      </div>
    )}

    <AnimatePresence>
      {showSlideSettings && activeSlide && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 xl:hidden" role="dialog" aria-modal="true" aria-labelledby="slide-settings-title" onClick={() => setShowSlideSettings(false)}>
          <motion.aside initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'tween', duration: 0.2 }} className="h-full w-full max-w-sm overflow-y-auto bg-white p-5 shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between"><div><h2 id="slide-settings-title" className="font-black text-slate-900">Настройки на слайда</h2><p className="mt-1 text-xs text-slate-500">{slideTypeLabels[activeSlide.type] || 'Слайд'} · {activeSlideIndex + 1} от {presentation.slides.length}</p></div><button aria-label="Затвори настройките" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setShowSlideSettings(false)}><X className="h-5 w-5" /></button></div>
            {activeSlide.points !== undefined && <label className="mb-4 grid gap-1 text-sm font-bold text-slate-700">Точки<input type="number" min="0" className="rounded-lg border border-slate-200 px-3 py-3 text-base" value={activeSlide.points} onChange={e => updateSlide({ points: Number(e.target.value) })} /></label>}
            <label className="mb-4 grid gap-1 text-sm font-bold text-slate-700">Учебна цел<input className="rounded-lg border border-slate-200 px-3 py-3 text-base font-normal" value={activeSlide.content.learningGoal || ''} placeholder="Какво ще научат?" onChange={e => updateContent({ learningGoal: e.target.value })} /></label>
            <label className="mb-4 grid gap-1 text-sm font-bold text-slate-700">Критерии за успех<textarea className="min-h-24 rounded-lg border border-slate-200 px-3 py-3 text-base font-normal" value={activeSlide.content.successCriteria || ''} placeholder="Как ще разберат, че са успели?" onChange={e => updateContent({ successCriteria: e.target.value })} /></label>
            {['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(activeSlide.type) && <label className="mb-4 grid gap-1 text-sm font-bold text-slate-700">Подсказка при грешен отговор<textarea className="min-h-24 rounded-lg border border-slate-200 px-3 py-3 text-base font-normal" value={activeSlide.content.hint || ''} placeholder="Кратка насока без готово решение" onChange={e => updateContent({ hint: e.target.value })} /></label>}
            <label className="mb-2 grid gap-1 text-sm font-bold text-slate-700">Време за отговор (сек.)<input type="number" min="0" max="120" className="rounded-lg border border-slate-200 px-3 py-3 text-base" value={activeSlide.duration || 0} onChange={e => updateSlide({ duration: Number(e.target.value) })} /></label><p className="text-xs text-slate-500">0 означава без ограничение.</p>
            <Button className="mt-6 w-full" onClick={() => setShowSlideSettings(false)}>Готово</Button>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>

    <AnimatePresence>
      {showPreflight && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="preflight-title">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} className="max-h-[85vh] w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 p-5"><div><h2 id="preflight-title" className="text-xl font-black text-slate-900">Проверка преди пускане</h2><p className="mt-1 text-sm text-slate-500">Проверяваме липсващи заглавия и настройки на задачите.</p></div><button aria-label="Затвори" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setShowPreflight(false)}><X className="h-5 w-5" /></button></div>
            <div className="max-h-[55vh] space-y-3 overflow-y-auto p-5">
              {preflightIssues.length === 0 ? <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-800"><CheckCircle2 className="h-5 w-5 shrink-0" /><p className="text-sm font-semibold">Не открих очевидни пропуски. Урокът е готов за преглед.</p></div> : <><div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900"><AlertTriangle className="h-5 w-5 shrink-0" />Има {preflightIssues.length} неща за преглед. Можеш да ги поправиш или да продължиш.</div>{preflightIssues.map((issue, issueIndex) => <button key={issueIndex} className="flex w-full items-start gap-3 rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-300 hover:bg-indigo-50" onClick={() => { setActiveSlideIndex(issue.index); setShowPreflight(false); }}><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-600">{issue.index + 1}</span><span className="text-sm text-slate-700">{issue.message}</span><span className="ml-auto text-xs font-bold text-indigo-600">Отвори</span></button>)}</>}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 p-4"><Button variant="secondary" onClick={() => setShowPreflight(false)}>Продължи редакцията</Button><Button variant="primary" onClick={() => { setShowPreflight(false); navigate(`/host/${id}`); }}><Play className="h-4 w-4" />Пусни урока</Button></div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>

    <AnimatePresence>
      {showStudentPreview && previewSlide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="student-preview-title">
          <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-slate-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3"><div><h2 id="student-preview-title" className="font-black text-slate-900">Преглед като ученик</h2><p className="text-xs text-slate-500">Слайд {previewIndex + 1} от {presentation.slides.length} · без изпращане на отговор</p></div><button aria-label="Затвори прегледа" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setShowStudentPreview(false)}><X className="h-5 w-5" /></button></div>
            <div className="overflow-y-auto p-5 sm:p-8"><div className="mx-auto max-w-2xl rounded-2xl bg-white p-5 shadow-sm sm:p-8" style={{ backgroundColor: previewSlide.content.backgroundColor || '#ffffff' }}><h3 className="mb-5 text-center font-black leading-tight text-slate-900" style={{ color: previewSlide.content.titleColor || undefined, fontSize: `clamp(1.5rem, 4vw, ${Math.min(previewSlide.content.titleSize || 40, 56)}px)` }}>{previewSlide.content.title || 'Без заглавие'}</h3>{previewSlide.content.body && <p className="mb-5 whitespace-pre-wrap text-base leading-relaxed text-slate-700">{previewSlide.content.body}</p>}{previewSlide.content.imageUrl && <img src={previewSlide.content.imageUrl} alt="" className="mb-5 max-h-80 w-full rounded-xl object-contain" />}{previewSlide.type === 'video' && previewSlide.content.videoUrl && <div className="mb-5 aspect-video overflow-hidden rounded-xl bg-slate-900"><iframe title="Преглед на видео" src={getYouTubeEmbedUrl(previewSlide.content.videoUrl)} className="h-full w-full" allowFullScreen /></div>}{['quiz-single', 'quiz-multi', 'boolean'].includes(previewSlide.type) && <div className="grid gap-3">{(previewSlide.content.options || []).map((option, i) => <div key={i} className="rounded-xl border border-slate-200 px-4 py-3 text-slate-700">{option.text || `Отговор ${i + 1}`}</div>)}</div>}{previewSlide.type === 'labeling' && <div className="mt-4 flex flex-wrap gap-2">{(previewSlide.content.labels || []).map(label => <span key={label.id} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-800">{label.text}</span>)}</div>}{previewSlide.type === 'matching' && <div className="grid gap-2">{(previewSlide.content.pairs || []).map(pair => <div key={pair.id} className="grid grid-cols-2 gap-2"><div className="rounded-lg border p-3">{pair.left}</div><div className="rounded-lg border p-3 text-slate-400">Свържи с…</div></div>)}</div>}{previewSlide.type === 'ordering' && <div className="grid gap-2">{(previewSlide.content.orderingItems || []).map((item, i) => <div key={item.id} className="rounded-lg border p-3 text-slate-700">{i + 1}. {item.text}</div>)}</div>}{previewSlide.type === 'categorization' && <div className="grid gap-3 sm:grid-cols-2">{(previewSlide.content.categories || []).map(category => <div key={category} className="rounded-xl border border-slate-200 p-3"><p className="mb-2 font-bold">{category}</p>{(previewSlide.content.categoryItems || []).filter(item => item.category === category).map(item => <div key={item.id} className="mb-1 rounded-lg bg-slate-50 p-2 text-sm">{item.text}</div>)}</div>)}</div>}{['open-question', 'free-response'].includes(previewSlide.type) && <div className="min-h-24 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-400">{previewSlide.content.placeholder || 'Напиши своя отговор…'}</div>}{previewSlide.type === 'whiteboard' && <div className="flex min-h-40 items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-slate-500">Поле за рисуване</div>}{previewSlide.content.hint && <p className="mt-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Подсказка: {previewSlide.content.hint}</p>}</div></div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-white p-4"><Button variant="secondary" disabled={previewIndex <= 0} onClick={() => setPreviewIndex(previewIndex - 1)}><ChevronLeft className="h-4 w-4" />Назад</Button><span className="text-xs font-semibold text-slate-500">{previewSlide.points ? `${previewSlide.points} т.` : ''}</span><Button variant="secondary" disabled={previewIndex >= presentation.slides.length - 1} onClick={() => setPreviewIndex(previewIndex + 1)}>Напред<ChevronRight className="h-4 w-4" /></Button></div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </>
  );
};

const HostView = ({ user }: { user: User }) => {
  const { id } = useParams();
  const [pin, setPin] = useState<string | null>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [hostOrderingPreview, setHostOrderingPreview] = useState<any[]>([]);
  const [riskStatsByStudent, setRiskStatsByStudent] = useState<Record<string, { answered: number; correct: number }>>({});
  const [studentScores, setStudentScores] = useState<Record<string, number>>({});
  const [trackableSlidesSeen, setTrackableSlidesSeen] = useState(0);
  const [currentSlide, setCurrentSlide] = useState<any>(null);
  const [responses, setResponses] = useState<Record<string, any>>({});
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [liveActivity, setLiveActivity] = useState<any>(null);
  const [showLiveComposer, setShowLiveComposer] = useState(false);
  const [liveActivityType, setLiveActivityType] = useState<'poll' | 'wordcloud' | 'free-response' | 'whiteboard'>('poll');
  const [liveQuestion, setLiveQuestion] = useState('');
  const [liveOptionsText, setLiveOptionsText] = useState('');
  const [expandedResponse, setExpandedResponse] = useState<any>(null);
  const [selectedLiveDrawingId, setSelectedLiveDrawingId] = useState<string | null>(null);
  const [pinnedLiveDrawingId, setPinnedLiveDrawingId] = useState<string | null>(null);
  const [manualGradePoints, setManualGradePoints] = useState(1);
  const [manualAwardByResponseKey, setManualAwardByResponseKey] = useState<Record<string, number>>({});
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [hostPrivacyMode, setHostPrivacyMode] = useState(false);
  const [isSavingReport, setIsSavingReport] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [isReportSaved, setIsReportSaved] = useState(false);
  const timerRef = useRef<any>(null);
  const ws = useRef<WebSocket | null>(null);
  const hostReconnectTimerRef = useRef<number | null>(null);
  const navigate = useNavigate();

  const [presentationData, setPresentationData] = useState<Presentation | null>(null);
  const latestPresentationRef = useRef<Presentation | null>(null);
  const latestPrivacyModeRef = useRef(false);
  const latestPinRef = useRef<string | null>(null);
  const applyManualGradesToReport = (reportData: any) => reportData;

  useEffect(() => {
    latestPresentationRef.current = presentationData;
  }, [presentationData]);

  useEffect(() => {
    latestPrivacyModeRef.current = hostPrivacyMode;
  }, [hostPrivacyMode]);

  useEffect(() => {
    latestPinRef.current = pin;
  }, [pin]);
  useEffect(() => {
    if (id) {
      // Fetch from API instead of Firestore
      apiFetch(`/api/presentations/${id}`, {
        headers: {  }
      })
        .then(res => res.json())
        .then(data => {
          if (data && !data.error) {
            if (data.slides) {
              data.slides = data.slides.map((s: any) => {
                if (s.type === 'matching' && !s.content.pairs) {
                  return { ...s, content: { ...s.content, pairs: [] } };
                }
                return s;
              });
            }
            setPresentationData(data);
          }
        })
        .catch(err => console.error("Failed to load presentation:", err));
    }
  }, [id, user.id]);

  useEffect(() => {
    if (timeLeft !== null && timeLeft > 0) {
      timerRef.current = setTimeout(() => setTimeLeft(timeLeft - 1), 1000);
    } else if (timeLeft === 0) {
      // Time up! Maybe auto-next or just lock responses
    }
    return () => clearTimeout(timerRef.current);
  }, [timeLeft]);

  useEffect(() => {
    if (currentSlide?.type === 'ordering') {
      const next = [...(currentSlide.content.orderingItems || [])];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      setHostOrderingPreview(next);
      return;
    }

    setHostOrderingPreview([]);
  }, [currentSlide]);

  useEffect(() => {
    const defaultPoints = typeof currentSlide?.points === 'number' ? currentSlide.points : 1;
    setManualGradePoints(Math.max(0, defaultPoints));
  }, [currentSlide?.id, currentSlide?.points]);

  useEffect(() => {
    let disposed = false;

    const clearHostReconnectTimer = () => {
      if (hostReconnectTimerRef.current !== null) {
        window.clearTimeout(hostReconnectTimerRef.current);
        hostReconnectTimerRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || hostReconnectTimerRef.current !== null) return;
      hostReconnectTimerRef.current = window.setTimeout(() => {
        hostReconnectTimerRef.current = null;
        connectHostSocket();
      }, 2000);
    };

    const connectHostSocket = async () => {
      if (disposed) return;
      try {
        const ticketResponse = await apiFetch('/api/auth/ws-ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ presentationId: id })
        });
        if (!ticketResponse.ok) throw new Error(`Host authorization failed (${ticketResponse.status})`);
        const { ticket } = await ticketResponse.json();
        if (disposed || typeof ticket !== 'string') return;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${window.location.host}`);
        ws.current = socket;

        socket.onopen = () => {
          clearHostReconnectTimer();
          setIsConnected(true);
          socket.send(JSON.stringify({ type: 'HOST_START', presentationId: id, ticket }));
        };

        socket.onerror = () => {
          setIsConnected(false);
        };

        socket.onclose = () => {
          setIsConnected(false);
          scheduleReconnect();
        };

        socket.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      switch (msg.type) {
        case 'ROOM_CREATED':
          setPin(msg.pin);
          if (msg.students) {
            setStudents(msg.students);
            setRiskStatsByStudent(Object.fromEntries(msg.students.map((student: any) => [student.id, { answered: 0, correct: 0 }])));
            setStudentScores(Object.fromEntries(msg.students.map((student: any) => [student.id, student.score || 0])));
          }
          if (msg.currentSlide) setCurrentSlide(msg.currentSlide);
          setLiveActivity(msg.liveActivity || null);
          break;
        case 'STUDENT_JOINED':
          setStudents(prev => {
            const existingIndex = prev.findIndex((student) => student.id === msg.id);
            if (existingIndex >= 0) {
              const updated = [...prev];
              updated[existingIndex] = { ...updated[existingIndex], name: msg.name, avatarSeed: msg.avatarSeed };
              return updated;
            }
            return [...prev, { id: msg.id, name: msg.name, avatarSeed: msg.avatarSeed }];
          });
          setRiskStatsByStudent(prev => ({ ...prev, [msg.id]: prev[msg.id] || { answered: 0, correct: 0 } }));
          setStudentScores(prev => ({ ...prev, [msg.id]: prev[msg.id] || 0 }));
          break;
        case 'STUDENT_LEFT':
          setStudents(prev => prev.filter(s => s.id !== msg.id));
          break;
        case 'SLIDE_UPDATE':
          console.log("Received slide update:", msg.slide);
          setCurrentSlide(msg.slide);
          setResponses({});
          if (isTrackableSlideForRisk(msg.slide)) {
            setTrackableSlidesSeen(prev => prev + 1);
          }
          if (msg.slide?.duration) {
            setTimeLeft(msg.slide.duration);
          } else {
            setTimeLeft(null);
          }
          break;
        case 'ERROR':
          alert(`Грешка: ${msg.message}`);
          break;
        case 'MANUAL_GRADE_UPDATED':
          if (typeof msg.score === 'number') {
            setStudentScores(prev => ({ ...prev, [msg.studentId]: msg.score }));
          }
          if (msg.leaderboard) setLeaderboard(msg.leaderboard);
          break;
        case 'RESPONSE_RECEIVED': {
          setResponses(prev => ({ ...prev, [msg.id]: msg.response }));
          if (msg.leaderboard) setLeaderboard(msg.leaderboard);
          if (typeof msg.score === 'number') {
            setStudentScores(prev => ({ ...prev, [msg.id]: msg.score }));
          }
          if (isTrackableSlideForRisk(currentSlide)) {
            const isCorrect = isResponseCorrectForSlide(currentSlide, msg.response);
            setRiskStatsByStudent(prev => {
              const current = prev[msg.id] || { answered: 0, correct: 0 };
              return {
                ...prev,
                [msg.id]: {
                  answered: current.answered + 1,
                  correct: current.correct + (isCorrect ? 1 : 0),
                },
              };
            });
          }
          break;
        }
        case 'LIVE_ACTIVITY_UPDATE':
          setLiveActivity(msg.activity || null);
          break;
        case 'LIVE_ACTIVITY_END':
          setLiveActivity(null);
          break;
        case 'PRESENTATION_FINISHED':
          setLeaderboard(msg.leaderboard);
          setShowLeaderboard(true);
          setCurrentSlide(null);
          setIsFinished(true);
          // Build the archived report from the authoritative session snapshot so it includes responses.
          const presentation = latestPresentationRef.current;
          const sessionPin = latestPinRef.current;
          if (presentation && sessionPin) {
            void (async () => {
              try {
                setIsSavingReport(true);
                const reportResponse = await apiFetch(`/api/sessions/${encodeURIComponent(sessionPin)}/report`);
                if (!reportResponse.ok) {
                  const errorBody = await reportResponse.text();
                  throw new Error(`Session report fetch failed (${reportResponse.status}): ${errorBody}`);
                }
                const reportData = applyManualGradesToReport(await reportResponse.json());

                const saveResponse = await apiFetch('/api/reports', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    presentationId: presentation.id,
                    presentationTitle: reportData.presentationTitle || presentation.title,
                    privacyMode: latestPrivacyModeRef.current,
                    data: reportData
                  })
                });

                if (!saveResponse.ok) {
                  const errorBody = await saveResponse.text();
                  throw new Error(`Auto-save report failed (${saveResponse.status}): ${errorBody}`);
                }

                setIsReportSaved(true);
                console.log('Report auto-saved successfully');
              } catch (err) {
                console.error("Auto-save report failed", err);
              } finally {
                setIsSavingReport(false);
              }
            })();
          } else {
            console.error("Auto-save report failed: active session or presentation is unavailable.");
          }
          break;
      }
        };
      } catch (error) {
        if (disposed) return;
        console.error("Host connection failed:", error);
        setIsConnected(false);
        scheduleReconnect();
      }
    };

    connectHostSocket();

    return () => {
      disposed = true;
      clearHostReconnectTimer();
      ws.current?.close();
    };
  }, [id]);

  const nextSlide = () => {
    ws.current?.send(JSON.stringify({ type: 'NEXT_SLIDE', pin, presentationId: id }));
  };

  const finishSession = async () => {
    if (!pin) return;
    if (isSavingReport) return;
    if (isReportSaved) {
      navigate('/reports');
      return;
    }

    try {
      setIsSavingReport(true);
      const res = await apiFetch(`/api/sessions/${pin}/report`);
      const data = applyManualGradesToReport(await res.json());
      
      const saveResponse = await apiFetch('/api/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          presentationId: id,
          presentationTitle: data.presentationTitle,
          privacyMode: hostPrivacyMode,
          data: data
        })
      });

      if (!saveResponse.ok) {
        const errorBody = await saveResponse.text();
        throw new Error(`Report save failed (${saveResponse.status}): ${errorBody}`);
      }

      setIsReportSaved(true);
      navigate('/reports');
    } catch (err) {
      console.error("Failed to save report", err);
      alert('Не успяхме да запазим доклада в Архива. Опитайте отново.');
    } finally {
      setIsSavingReport(false);
    }
  };

  const downloadReport = async () => {
    if (!pin || isDownloadingReport) return;
    setIsDownloadingReport(true);
    try {
      const res = await apiFetch(`/api/sessions/${pin}/report`);
      if (!res.ok) {
        throw new Error(`Report fetch failed (${res.status})`);
      }
      const data = applyManualGradesToReport(await res.json());

      const [{ jsPDF }, autoTableModule] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable')
      ]);
      const autoTable = autoTableModule.default;
      const doc = new jsPDF();
    let pdfFont = 'helvetica';

      // Add Cyrillic support by loading a font
      try {
        const fontUrl = 'https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Regular.ttf';
        const fontRes = await fetch(fontUrl);
        const fontBuffer = await fontRes.arrayBuffer();
        const fontBase64 = btoa(
          new Uint8Array(fontBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
        );
        doc.addFileToVFS('Roboto-Regular.ttf', fontBase64);
        doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
        pdfFont = 'Roboto';
        doc.setFont(pdfFont);
      } catch (e) {
        console.warn("Could not load Cyrillic font, falling back to default", e);
      }
      
      // Title
      doc.setFontSize(22);
      doc.text("Отчет от презентация", 105, 20, { align: "center" });
      
      doc.setFontSize(16);
      doc.text(data.presentationTitle, 105, 30, { align: "center" });
      
      doc.setFontSize(12);
      doc.text(`Дата: ${data.date}`, 20, 45);
      doc.text(`PIN: ${pin}`, 20, 52);
      
      // Summary Stats
      const totalStudents = data.students.length;
      const avgScore = data.students.reduce((acc: number, s: any) => acc + s.score, 0) / (totalStudents || 1);
      
      doc.text(`Брой ученици: ${totalStudents}`, 20, 65);
      doc.text(`Среден резултат: ${avgScore.toFixed(1)} т.`, 20, 72);

      const trackableSlides = (data.slides || []).map((slide: any, idx: number) => ({ slide, idx })).filter(({ slide }: any) =>
        isTrackableSlideForRisk(slide) || (data.manualGrades || []).some((grade: any) => String(grade.slideId) === String(slide.id))
      );
      const atRiskList = (data.students || [])
        .map((student: any) => {
          const attempted = trackableSlides.filter(({ idx, slide }: any) => {
            const response = getResponseForSlide(student, idx, slide);
            return (response !== undefined && response !== null) || !!getManualGradeForStudentSlide(data, student, slide);
          });
          const correct = attempted.filter(({ idx, slide }: any) => {
            if (getManualGradeForStudentSlide(data, student, slide)) return true;
            const response = getResponseForSlide(student, idx, slide);
            return isResponseCorrectForSlide(slide, response);
          }).length;
          const activityRate = trackableSlides.length ? attempted.length / trackableSlides.length : 1;
          const accuracyRate = attempted.length ? correct / attempted.length : 0;
          const signals = getRiskSignals({ activityRate, accuracyRate, score: student.score || 0 });
          return { ...student, signals };
        })
        .filter((student: any) => student.signals.length > 0)
        .sort((a: any, b: any) => b.signals.length - a.signals.length || a.score - b.score)
        .slice(0, 5);

      // Student Scores Table
      const tableData = data.students
        .sort((a: any, b: any) => b.score - a.score)
        .map((s: any, i: number) => [i + 1, s.name, s.score]);
      
      autoTable(doc, {
        startY: 80,
        head: [['#', 'Име на ученик', 'Точки']],
        body: tableData,
        theme: 'striped',
        headStyles: { fillColor: [79, 70, 229], font: pdfFont, fontStyle: 'normal' },
        styles: { font: pdfFont, fontStyle: 'normal' }
      });

      // Question Analysis
      let currentY = (doc as any).lastAutoTable.finalY + 20;
      doc.setFontSize(16);
      doc.text("Анализ по въпроси", 20, currentY);
      currentY += 10;

      getReportQuestionStats(data).forEach((item: any) => {
        if (currentY > 250) {
          doc.addPage();
          currentY = 20;
          doc.setFont(pdfFont);
        }
        doc.setFontSize(12);
        doc.setFont(pdfFont, "normal");
        doc.text(`Въпрос ${item.index + 1}: ${item.title}`, 20, currentY);
        doc.text(`Успеваемост: ${item.accuracy.toFixed(1)}% (${item.correctCount}/${item.responsesCount})`, 20, currentY + 7);
        doc.text(`Участие: ${item.participation.toFixed(1)}%`, 20, currentY + 14);
        currentY += 24;
      });

      if ((data.manualGrades || []).length > 0) {
        if (currentY > 240) {
          doc.addPage();
          currentY = 20;
        }
        doc.setFontSize(15);
        doc.text('Оценки от учителя', 20, currentY);
        currentY += 8;
        doc.setFontSize(11);
        data.manualGrades.forEach((grade: any) => {
          if (currentY > 275) {
            doc.addPage();
            currentY = 20;
          }
          doc.text(`${grade.slideTitle} — ${grade.studentName}: +${grade.points} т.`, 20, currentY);
          currentY += 6;
        });
      }

      if (atRiskList.length > 0) {
        if (currentY > 240) {
          doc.addPage();
          currentY = 20;
        }
        doc.setFontSize(15);
        doc.text('Teacher highlights (Рискови ученици)', 20, currentY);
        currentY += 8;
        doc.setFontSize(11);
        atRiskList.forEach((student: any) => {
          doc.text(`- ${student.name}: ${student.signals.join(', ')}`, 20, currentY);
          currentY += 6;
        });
      }
      
      doc.save(`report-${pin}.pdf`);
    } catch (err) {
      console.error("Failed to download report", err);
      alert('Не успяхме да изтеглим отчета. Опитайте отново.');
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const chartData = useMemo(() => {
    if (!currentSlide || !currentSlide.content.options) return [];
    
    return currentSlide.content.options.map((opt: any, idx: number) => {
      const count = Object.values(responses).filter(r => 
        Array.isArray(r) ? r.includes(idx) : r === idx
      ).length;
      return {
        name: opt.text,
        votes: count,
        isCorrect: opt.isCorrect
      };
    });
  }, [currentSlide, responses]);

  const getManualResponseKey = (studentId: string) => `${currentSlide?.id || 'no-slide'}:${studentId}`;

  const toggleManualGrade = (studentId: string, checked: boolean) => {
    const slideId = String(currentSlide?.id || '');
    if (!slideId || !ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    const key = getManualResponseKey(studentId);
    const awardedPoints = checked ? (Number(manualGradePoints) || 0) : 0;
    setManualAwardByResponseKey((prev) => {
      const next = { ...prev };
      if (checked) next[key] = awardedPoints;
      else delete next[key];
      return next;
    });
    ws.current.send(JSON.stringify({
      type: 'HOST_MANUAL_GRADE',
      studentId,
      slideId,
      checked,
      points: awardedPoints,
    }));
  };

  const sortedLeaderboard = useMemo(() => {
    return [...leaderboard]
      .map((student: any) => ({
        ...student,
        displayScore: Number((student.score || 0).toFixed(2))
      }))
      .sort((a: any, b: any) => b.displayScore - a.displayScore)
      .slice(0, 5);
  }, [leaderboard]);

  const atRiskInsights = useMemo(() => {
    const list = students
      .map((student: any) => {
        const stats = riskStatsByStudent[student.id] || { answered: 0, correct: 0 };
        const activityRate = trackableSlidesSeen > 0 ? stats.answered / trackableSlidesSeen : 1;
        const accuracyRate = stats.answered > 0 ? stats.correct / stats.answered : 0;
        const score = studentScores[student.id] ?? student.score ?? 0;
        const signals = getRiskSignals({ activityRate, accuracyRate, score });
        return {
          ...student,
          score,
          signals,
          activityRate,
          accuracyRate,
        };
      })
      .filter((student: any) => student.signals.length > 0)
      .sort((a: any, b: any) => b.signals.length - a.signals.length || a.score - b.score);

    return {
      atRiskCount: list.length,
      atRiskList: list.slice(0, 5),
    };
  }, [students, riskStatsByStudent, studentScores, trackableSlidesSeen]);

  useEffect(() => {
    if (!liveActivity || liveActivity.type !== 'whiteboard') {
      setSelectedLiveDrawingId(null);
      setPinnedLiveDrawingId(null);
      return;
    }

    const drawings = liveActivity.drawings || [];
    if (drawings.length === 0) {
      setSelectedLiveDrawingId(null);
      setPinnedLiveDrawingId(null);
      return;
    }

    if (!selectedLiveDrawingId || !drawings.some((drawing) => drawing.id === selectedLiveDrawingId)) {
      setSelectedLiveDrawingId(drawings[0].id);
    }

    if (pinnedLiveDrawingId && !drawings.some((drawing) => drawing.id === pinnedLiveDrawingId)) {
      setPinnedLiveDrawingId(null);
    }
  }, [liveActivity, selectedLiveDrawingId, pinnedLiveDrawingId]);

  if (!pin) return (
    <div className="h-screen flex items-center justify-center bg-indigo-600 text-white">
      <div className="text-center">
        <Loader2 className="w-12 h-12 animate-spin mx-auto mb-4" />
        <p className="text-xl">Генериране на PIN код...</p>
      </div>
    </div>
  );

  const startPresentation = () => {
    if (!pin) return;
    ws.current?.send(JSON.stringify({ 
      type: 'START_PRESENTATION', 
      pin, 
      presentationId: id,
      privacyMode: hostPrivacyMode 
    }));
  };

  // Lobby or Finished

  const startLiveActivity = () => {
    if (!pin || !ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    const question = liveQuestion.trim();
    if (!question) {
      alert('Въведете въпрос за live активността.');
      return;
    }

    const options = liveActivityType === 'poll'
      ? liveOptionsText
          .split(/\r?\n/)
          .map((option) => option.trim())
          .filter(Boolean)
      : [];

    if (liveActivityType === 'poll' && options.length < 2) {
      alert('Анкетата изисква поне 2 опции.');
      return;
    }

    ws.current.send(JSON.stringify({
      type: 'HOST_START_ACTIVITY',
      pin,
      activityType: liveActivityType,
      question,
      options
    }));
    setShowLiveComposer(false);
  };

  const endLiveActivity = () => {
    if (!pin || !ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    ws.current.send(JSON.stringify({ type: 'HOST_END_ACTIVITY', pin }));
    setLiveActivity(null);
  };

  const resetLiveActivityResponses = () => {
    if (!pin || !ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    ws.current.send(JSON.stringify({ type: 'HOST_RESET_ACTIVITY_RESPONSES', pin }));
  };

  const liveWhiteboardDrawings = liveActivity?.type === 'whiteboard' ? (liveActivity.drawings || []) : [];
  const selectedLiveDrawing = liveWhiteboardDrawings.find((drawing) => drawing.id === selectedLiveDrawingId) || null;
  const pinnedLiveDrawing = liveWhiteboardDrawings.find((drawing) => drawing.id === pinnedLiveDrawingId) || null;
  const selectedLiveDrawingIndex = selectedLiveDrawing
    ? liveWhiteboardDrawings.findIndex((drawing) => drawing.id === selectedLiveDrawing.id)
    : -1;
  const unansweredLiveStudents = liveActivity ? Math.max(0, students.length - liveActivity.totalResponses) : 0;
  const liveResponsesSummary = liveActivity
    ? (students.length > 0
      ? `${liveActivity.totalResponses}/${students.length} • Чакат: ${unansweredLiveStudents}`
      : `${liveActivity.totalResponses} отговора`)
    : '';

  if (!currentSlide) {
    const joinUrl = pin ? `${window.location.origin}/join?pin=${pin}` : '';
    
    if (isFinished) {
      return (
        <div className="h-screen bg-indigo-600 text-white flex flex-col items-center justify-center p-12">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white text-gray-900 p-12 rounded-[3rem] shadow-2xl max-w-4xl w-full text-center"
          >
            <Award className="w-24 h-24 text-yellow-500 mx-auto mb-6" />
            <h1 className="text-5xl font-black mb-2 uppercase tracking-tighter">Край на урока!</h1>
            <p className="text-gray-500 text-xl mb-12">Поздравления за всички участници!</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
              <div className="space-y-6">
                <h3 className="text-2xl font-black text-left flex items-center gap-2">
                  <Users className="text-indigo-600" /> Финално класиране
                </h3>
                <div className="space-y-4">
                  {leaderboard.map((s, i) => (
                    <div key={i} className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                      <div className="flex items-center gap-3">
                        <span className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${i === 0 ? 'bg-yellow-400 text-yellow-900' : i === 1 ? 'bg-gray-300 text-gray-800' : 'bg-orange-400 text-orange-900'}`}>
                          {i + 1}
                        </span>
                        <img src={getAvatarUrl(s.avatarSeed || s.name)} className="w-10 h-10" alt="avatar" />
                        <span className="font-bold text-lg">{s.name}</span>
                      </div>
                      <span className="font-black text-2xl text-indigo-600">{s.score}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-col justify-center gap-3 sm:gap-4">
                <div className="bg-indigo-50 p-8 rounded-3xl border border-indigo-100">
                  <h4 className="text-indigo-600 font-bold mb-2">Общо ученици</h4>
                  <div className="text-5xl font-black">{students.length}</div>
                </div>
                <Button className="h-12 text-base sm:h-14 sm:text-lg" onClick={downloadReport} disabled={isDownloadingReport} title="Изтегли PDF отчет" aria-label="Изтегли PDF отчет">
                  <Download className="h-5 w-5" /> <span className="sm:hidden">PDF</span><span className="hidden sm:inline">{isDownloadingReport ? 'Генериране…' : 'Изтегли PDF отчет'}</span>
                </Button>
                <Button variant="secondary" className="h-12 text-base sm:h-14 sm:text-lg" onClick={finishSession} disabled={isSavingReport} title={isReportSaved ? 'Към докладите' : 'Запази в доклади'} aria-label={isReportSaved ? 'Към докладите' : 'Запази в доклади'}>
                  <Save className="h-5 w-5" /> <span className="sm:hidden">{isSavingReport ? '…' : isReportSaved ? 'Доклади' : 'Запази'}</span><span className="hidden sm:inline">{isSavingReport ? 'Запазване…' : isReportSaved ? 'Към докладите' : 'Запази в докладите'}</span>
                </Button>
                <Button variant="ghost" className="h-12 text-base sm:h-14 sm:text-lg" onClick={() => navigate('/')} title="Към таблото" aria-label="Към таблото">
                  <Layout className="h-5 w-5" /> <span className="sm:hidden">Табло</span><span className="hidden sm:inline">Към таблото</span>
                </Button>
                {!isReportSaved && <p className="text-xs text-gray-400">Запази отчета, за да го добавиш в архива на сесиите.</p>}
              </div>
            </div>
          </motion.div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-indigo-600 text-white flex flex-col p-4 sm:p-8 lg:p-12">
        <div className="flex-1 flex flex-col items-center justify-center">
          <div className="mb-8 flex flex-col items-center gap-6 md:flex-row md:gap-12">
            <div className="text-center">
              <p className="text-2xl opacity-80 mb-4">Присъединете се на:</p>
              <h1 className="text-8xl font-black tracking-widest mb-4">{pin || '......'}</h1>
              <p className="text-xl opacity-60">{pin ? 'или сканирайте QR кода' : 'Свързваме се със сървъра...'}</p>
            </div>
            <div className="bg-white p-6 rounded-3xl shadow-2xl">
              {pin ? (
                <QRCodeSVG
                  value={joinUrl}
                  size={200}
                  level="H"
                  includeMargin={false}
                  imageSettings={{
                    src: "https://lucide.dev/logo.svg",
                    x: undefined,
                    y: undefined,
                    height: 40,
                    width: 40,
                    excavate: true,
                  }}
                />
              ) : (
                <div className="w-[200px] h-[200px] rounded-2xl border-2 border-dashed border-indigo-200 flex items-center justify-center text-indigo-400 font-semibold text-sm">
                  Няма връзка
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 text-xl bg-white/10 px-6 py-3 rounded-full">
              <Users className="w-6 h-6" />
              <span>{students.length} ученици са тук</span>
            </div>
            {presentationData && presentationData.slides.length === 0 && (
              <div className="bg-red-500/20 text-red-200 px-6 py-3 rounded-full border border-red-500/50 flex items-center gap-2">
                <X className="w-5 h-5" />
                <span>Презентацията няма слайдове!</span>
              </div>
            )}
            <Button 
              variant="ghost" 
              className="text-white/60 hover:text-white hover:bg-white/10"
              onClick={() => ws.current?.send(JSON.stringify({ type: 'HOST_START', presentationId: id }))}
            >
              <Loader2 className="w-4 h-4" /> Опресни списъка
            </Button>
          </div>
        </div>
        
        <div className="grid grid-cols-6 gap-4 mb-12">
          <AnimatePresence>
            {students.map(s => (
                <motion.div 
                  key={s.id}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  className="bg-white/20 p-4 rounded-2xl text-center font-bold flex flex-col items-center gap-2"
                >
                  <img src={getAvatarUrl(s.avatarSeed || s.name)} className="w-12 h-12" alt="avatar" />
                  <span className="truncate w-full">{s.name}</span>
                </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <Button 
          variant="primary" 
          className="w-full max-w-md mx-auto h-16 text-xl shadow-xl mb-4"
          onClick={startPresentation}
          disabled={students.length === 0 || (presentationData?.slides.length === 0)}
        >
          Започни Презентацията
        </Button>

        <div className="flex items-center justify-center gap-3 text-white/60">
          <input 
            type="checkbox" 
            id="privacy-mode" 
            checked={hostPrivacyMode}
            onChange={(e) => setHostPrivacyMode(e.target.checked)}
            className="w-5 h-5 rounded border-white/20 bg-white/10 text-indigo-500 focus:ring-indigo-500"
          />
          <label htmlFor="privacy-mode" className="text-sm font-bold flex items-center gap-2 cursor-pointer select-none">
            <Shield className="w-4 h-4" /> Режим за поверителност (Анонимни ученици в отчета)
          </label>
        </div>
      </div>
    );
  }

  // Presentation View
  return (
    <div className="h-screen flex flex-col bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-3 py-3 sm:px-5 lg:px-8 flex flex-wrap justify-between items-center gap-3">
        <div className="min-w-0 flex flex-1 items-center gap-2 sm:gap-4">
          <Button variant="ghost" className="h-10 w-10 !px-0 !py-0 sm:w-auto sm:!px-4 sm:!py-2" title="Назад към таблото" aria-label="Назад към таблото" onClick={() => navigate('/')}><ChevronLeft className="w-4 h-4" /><span className="hidden sm:inline">Назад</span></Button>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500 animate-pulse'}`} />
            <div className="bg-indigo-600 text-white px-3 sm:px-4 py-1 rounded-full text-sm font-bold">PIN: {pin}</div>
          </div>
          <h2 className="min-w-0 max-w-[32vw] truncate text-base font-bold text-gray-900 sm:max-w-[40vw] sm:text-lg xl:max-w-[28vw] xl:text-xl" title={currentSlide.content.title}>{currentSlide.content.title}</h2>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 xl:gap-4">
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 xl:w-auto xl:!px-4 xl:!py-2" title="Класация" aria-label="Покажи класацията" onClick={() => {
            const newState = !showLeaderboard;
            setShowLeaderboard(newState);
            ws.current?.send(JSON.stringify({ type: 'TOGGLE_LEADERBOARD', pin, show: newState }));
          }}>
            <Users className="w-4 h-4" /><span className="hidden xl:inline">Класация</span>
          </Button>
          {!liveActivity ? (
            <div className="flex items-center gap-2 px-2 py-1 rounded-2xl border border-indigo-100 bg-indigo-50/60">
              <button
                type="button"
                title="Анкета Live"
                aria-label="Анкета Live"
                onClick={() => { setLiveActivityType('poll'); setShowLiveComposer(true); }}
                className="w-11 h-11 rounded-xl border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100 transition-all flex items-center justify-center"
              >
                <BarChart3 className="w-5 h-5" />
              </button>
              <button
                type="button"
                title="Облак от думи"
                aria-label="Облак от думи"
                onClick={() => { setLiveActivityType('wordcloud'); setShowLiveComposer(true); }}
                className="w-11 h-11 rounded-xl border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100 transition-all flex items-center justify-center"
              >
                <MessageSquare className="w-5 h-5" />
              </button>
              <button
                type="button"
                title="Свободен отговор"
                aria-label="Свободен отговор"
                onClick={() => { setLiveActivityType('free-response'); setShowLiveComposer(true); }}
                className="w-11 h-11 rounded-xl border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100 transition-all flex items-center justify-center"
              >
                <Type className="w-5 h-5" />
              </button>
              <button
                type="button"
                title="Бяла дъска"
                aria-label="Бяла дъска"
                onClick={() => { setLiveActivityType('whiteboard'); setShowLiveComposer(true); }}
                className="w-11 h-11 rounded-xl border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100 transition-all flex items-center justify-center"
              >
                <Palette className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <Button variant="danger" className="h-10 w-10 !px-0 !py-0 xl:w-auto xl:!px-4 xl:!py-2" title="Спри Live активност" aria-label="Спри Live активност" onClick={endLiveActivity}>
              <X className="w-4 h-4" /><span className="hidden xl:inline">Спри Live активност</span>
            </Button>
          )}
          <Button variant="secondary" className="h-10 w-10 !px-0 !py-0 xl:w-auto xl:!px-4 xl:!py-2" title="PDF отчет" aria-label="Изтегли PDF отчет" onClick={downloadReport}>
            <Download className="w-4 h-4" /><span className="hidden xl:inline">PDF Отчет</span>
          </Button>
          {timeLeft !== null && (
            <div className={`flex items-center gap-2 font-black text-2xl ${timeLeft < 10 ? 'text-red-500 animate-pulse' : 'text-indigo-600'}`}>
              <Loader2 className={`w-6 h-6 ${timeLeft > 0 ? 'animate-spin' : ''}`} />
              {timeLeft}s
            </div>
          )}
          <div className="flex items-center gap-1 text-gray-500" aria-label={`${Object.keys(responses).length} от ${students.length} ученици отговориха`} title="Отговорили ученици">
            <Users className="w-5 h-5" />
            <span className="text-sm font-bold">{Object.keys(responses).length}/{students.length}</span>
          </div>
          <Button className="h-10 w-10 !px-0 !py-0 xl:w-auto xl:!px-4 xl:!py-2" title="Следващ слайд" aria-label="Следващ слайд" onClick={nextSlide}><span className="hidden xl:inline">Следващ Слайд</span><ChevronRight className="w-4 h-4" /></Button>
          <Button variant="danger" className="h-10 w-10 !px-0 !py-0 xl:w-auto xl:!px-4 xl:!py-2" title="Край на урока" aria-label="Край на урока" onClick={finishSession}><X className="w-4 h-4" /><span className="hidden xl:inline">Край</span></Button>
        </div>
      </header>

      <main className="flex-1 p-3 sm:p-6 lg:p-12 flex flex-col items-center justify-center relative">
        {currentSlide?.content?.learningGoal && (
          <div className="relative z-10 mb-4 w-full max-w-5xl rounded-xl border border-indigo-100 bg-white/90 px-4 py-3 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">Цел на слайда</div>
            <div className="font-semibold text-gray-800">{currentSlide.content.learningGoal}</div>
            {currentSlide.content.successCriteria && <div className="mt-1 text-xs text-gray-500">Успех: {currentSlide.content.successCriteria}</div>}
          </div>
        )}
        {presentationData?.globalBackgroundImage && (
          <div 
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{ backgroundImage: `url(${presentationData.globalBackgroundImage})`, backgroundSize: 'cover' }}
          />
        )}
        {showLiveComposer && (
          <div className="absolute inset-0 z-30 bg-black/40 flex items-center justify-center p-6">
            <Card className="w-full max-w-xl p-6 space-y-4">
              <h3 className="text-xl font-black text-gray-900">
                {liveActivityType === 'poll'
                  ? 'Стартирай live анкета'
                  : liveActivityType === 'wordcloud'
                    ? 'Стартирай live облак от думи'
                    : liveActivityType === 'free-response'
                      ? 'Стартирай live свободен отговор'
                      : 'Стартирай live бяла дъска'}
              </h3>
              <input
                className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 focus:border-indigo-500 focus:ring-0"
                placeholder="Въпрос към учениците"
                value={liveQuestion}
                onChange={(e) => setLiveQuestion(e.target.value)}
              />
              {liveActivityType === 'poll' && (
                <textarea
                  className="w-full min-h-[120px] border-2 border-gray-200 rounded-xl px-4 py-3 focus:border-indigo-500 focus:ring-0"
                  placeholder="Опции, по една на ред"
                  value={liveOptionsText}
                  onChange={(e) => setLiveOptionsText(e.target.value)}
                />
              )}
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setShowLiveComposer(false)}>Отказ</Button>
                <Button onClick={startLiveActivity}>Пусни</Button>
              </div>
            </Card>
          </div>
        )}

        {liveActivity && (
          <div className="absolute left-12 top-12 z-20 w-[420px] max-w-[45vw]">
            <Card className="p-5 space-y-4 shadow-xl border border-indigo-100 bg-white/95 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-widest text-indigo-500">Live активност</span>
                <span className="text-sm font-bold text-gray-500">
                  {liveResponsesSummary}
                </span>
              </div>
              <h4 className="text-lg font-black text-gray-900">{liveActivity.question}</h4>
              {liveActivity.type === 'poll' ? (
                <div className="space-y-2">
                  {(liveActivity.counts || []).map((item) => {
                    const maxCount = Math.max(1, ...(liveActivity.counts || []).map((x) => x.count));
                    const width = (item.count / maxCount) * 100;
                    return (
                      <div key={item.option}>
                        <div className="flex items-center justify-between text-sm font-semibold text-gray-700 mb-1">
                          <span>{item.option}</span>
                          <span>{item.count}</span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                          <div className="h-full bg-indigo-500" style={{ width: `${width}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : liveActivity.type === 'wordcloud' ? (
                <div className="flex flex-wrap gap-2">
                  {(liveActivity.words || []).map((item) => (
                    <span key={item.word} className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold" style={{ fontSize: `${12 + Math.min(item.count, 6) * 3}px` }}>
                      {item.word}
                    </span>
                  ))}
                </div>
              ) : liveActivity.type === 'free-response' ? (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {(liveActivity.responses || []).map((item, idx) => (
                    <div key={`${item.value}-${idx}`} className="flex items-start justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50 px-3 py-2">
                      <p className="text-sm font-medium text-gray-700 whitespace-pre-wrap">{item.value}</p>
                      <span className="text-xs font-black text-indigo-600">x{item.count}</span>
                    </div>
                  ))}
                  {(liveActivity.responses || []).length === 0 && (
                    <p className="text-sm text-gray-400 italic">Все още няма изпратени отговори.</p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-widest text-gray-500">
                      Рунд рисунки ({liveWhiteboardDrawings.length})
                    </p>
                    <Button className="px-3 py-1.5 text-xs" variant="secondary" onClick={resetLiveActivityResponses}>
                      Нов рунд
                    </Button>
                  </div>

                  {selectedLiveDrawing && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-2 space-y-2">
                      <img src={selectedLiveDrawing.value} alt="Избрана рисунка" className="w-full h-44 object-contain rounded-lg bg-white" />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <Button
                            className="px-2 py-1 text-xs"
                            variant="secondary"
                            disabled={selectedLiveDrawingIndex <= 0}
                            onClick={() => {
                              if (selectedLiveDrawingIndex <= 0) return;
                              setSelectedLiveDrawingId(liveWhiteboardDrawings[selectedLiveDrawingIndex - 1].id);
                            }}
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </Button>
                          <span className="text-xs font-semibold text-gray-600">
                            {selectedLiveDrawingIndex + 1}/{liveWhiteboardDrawings.length}
                          </span>
                          <Button
                            className="px-2 py-1 text-xs"
                            variant="secondary"
                            disabled={selectedLiveDrawingIndex === -1 || selectedLiveDrawingIndex >= liveWhiteboardDrawings.length - 1}
                            onClick={() => {
                              if (selectedLiveDrawingIndex === -1 || selectedLiveDrawingIndex >= liveWhiteboardDrawings.length - 1) return;
                              setSelectedLiveDrawingId(liveWhiteboardDrawings[selectedLiveDrawingIndex + 1].id);
                            }}
                          >
                            <ChevronRight className="w-3 h-3" />
                          </Button>
                        </div>
                        <Button
                          className="px-3 py-1 text-xs"
                          variant={pinnedLiveDrawingId === selectedLiveDrawing.id ? 'danger' : 'secondary'}
                          onClick={() => setPinnedLiveDrawingId((prev) => (prev === selectedLiveDrawing.id ? null : selectedLiveDrawing.id))}
                        >
                          {pinnedLiveDrawingId === selectedLiveDrawing.id ? 'Откачи' : 'Закрепи'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {pinnedLiveDrawing && (
                    <div className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2">
                      📌 Закрепена рисунка за обсъждане.
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                    {liveWhiteboardDrawings.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedLiveDrawingId(item.id)}
                        className={`rounded-xl border bg-white p-1 transition ${selectedLiveDrawingId === item.id ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-gray-200 hover:border-indigo-300'}`}
                      >
                        <img src={item.value} alt="Student drawing" className="w-full h-24 object-contain rounded-lg bg-white" />
                      </button>
                    ))}
                    {liveWhiteboardDrawings.length === 0 && (
                      <p className="text-sm text-gray-400 italic col-span-3">Все още няма изпратени рисунки.</p>
                    )}
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}

        {showLeaderboard && (
          <motion.div 
            initial={{ x: 300, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 300, opacity: 0 }}
            className="absolute right-12 top-12 bottom-12 w-96 bg-white shadow-2xl rounded-3xl p-8 z-20 border border-gray-100 overflow-y-auto"
          >
            <h3 className="text-2xl font-black mb-8 flex items-center gap-2">
              <Users className="text-indigo-600" /> Топ 5
            </h3>
            <div className="space-y-4">
              {sortedLeaderboard.map((s, i) => {
                const riskEntry = atRiskInsights.atRiskList.find((student: any) => student.name === s.name);
                return (
                <div key={i} className={`flex items-center justify-between p-4 rounded-2xl ${riskEntry ? 'bg-amber-50 border border-amber-100' : 'bg-gray-50'}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[10px] flex items-center justify-center font-bold">
                      {i + 1}
                    </span>
                    <img src={getAvatarUrl(s.avatarSeed || s.name)} className="w-8 h-8" alt="avatar" />
                    <div className="min-w-0">
                      <span className="font-bold block truncate">{s.name}</span>
                      {riskEntry && <span className="text-[10px] font-bold text-amber-700">⚠ Риск: {riskEntry.signals.join(', ')}</span>}
                    </div>
                  </div>
                  <span className="font-black text-indigo-600">{s.displayScore}</span>
                </div>
                );
              })}
            </div>

            {atRiskInsights.atRiskCount > 0 && (
              <div className="mt-8 bg-amber-50 border border-amber-100 rounded-2xl p-4">
                <h4 className="text-xs font-black text-amber-800 uppercase tracking-widest mb-3">
                  ⚠ Рискови ученици ({atRiskInsights.atRiskCount})
                </h4>
                <div className="space-y-2">
                  {atRiskInsights.atRiskList.map((student: any) => (
                    <div key={student.id} className="p-3 rounded-xl bg-white border border-amber-100">
                      <div className="text-sm font-bold text-gray-900">{student.name}</div>
                      <div className="text-xs text-amber-700 font-semibold">{student.signals.join(', ')}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}

        <Card 
          className="w-full max-w-5xl min-h-[600px] flex flex-col p-12 overflow-hidden relative z-10 transition-colors"
          style={{ backgroundColor: currentSlide.content.backgroundColor || '#ffffff' }}
        >
          {presentationData?.globalBackgroundImage && (
            <div 
              className="absolute inset-0 opacity-15 pointer-events-none"
              style={{ backgroundImage: `url(${presentationData.globalBackgroundImage})`, backgroundSize: 'cover' }}
            />
          )}
          <h1 
            className="font-bold mb-8 text-center leading-tight relative z-10"
            style={{ 
              fontSize: `${currentSlide.content.titleSize || (currentSlide.type === 'title' ? 72 : 40)}px`,
              color: currentSlide.content.titleColor || '#000000'
            }}
          >
            {currentSlide.content.title}
          </h1>
          
          <div className="flex-1 flex flex-col items-center justify-center">
            {currentSlide.type === 'text-image' && (
              <div className={`flex gap-12 w-full items-center ${
                currentSlide.content.layout === 'top' ? 'flex-col' : 
                currentSlide.content.layout === 'bottom' ? 'flex-col-reverse' :
                currentSlide.content.layout === 'right' ? 'flex-row-reverse' : 
                currentSlide.content.layout === 'full' ? 'flex-col' : 'flex-row'
              }`}>
                <div className={`flex-1 ${currentSlide.content.layout === 'full' ? 'w-full text-center' : ''}`}>
                  <p 
                    className="leading-relaxed whitespace-pre-wrap"
                    style={{ 
                      fontSize: `${currentSlide.content.bodySize || 24}px`,
                      color: currentSlide.content.bodyColor || '#4b5563'
                    }}
                  >
                    {currentSlide.content.body}
                  </p>
                </div>
                {currentSlide.content.layout !== 'full' && currentSlide.content.imageUrl && (
                  <div className="flex-1 flex justify-center">
                    <img 
                      src={currentSlide.content.imageUrl} 
                      style={{ width: `${currentSlide.content.imageScale || 100}%` }}
                      className="rounded-2xl shadow-lg object-contain max-h-[60vh]" 
                      alt="Slide" 
                    />
                  </div>
                )}
              </div>
            )}

            {currentSlide.type === 'video' && currentSlide.content.videoUrl && (
              <div className="w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black">
                {currentSlide.content.videoUrl.includes('youtube.com') || currentSlide.content.videoUrl.includes('youtu.be') ? (
                  <iframe 
                    className="w-full h-full"
                    src={getYouTubeEmbedUrl(currentSlide.content.videoUrl)}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video src={currentSlide.content.videoUrl} controls className="w-full h-full" />
                )}
              </div>
            )}

            {(currentSlide.type === 'quiz-single' || currentSlide.type === 'quiz-multi' || currentSlide.type === 'boolean') && (
              <div className="w-full h-[400px] mt-8">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 14, fontWeight: 600 }} />
                    <YAxis hide />
                    <Tooltip 
                      cursor={{ fill: 'rgba(79, 70, 229, 0.05)' }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          return (
                            <div className="bg-white p-4 shadow-xl rounded-xl border border-gray-100">
                              <p className="font-bold text-gray-900">{payload[0].payload.name}</p>
                              <p className="text-indigo-600 font-black text-xl">{payload[0].value} гласа</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="votes" radius={[10, 10, 0, 0]}>
                      {chartData.map((entry: any, index: number) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={entry.isCorrect ? '#10b981' : '#4f46e5'} 
                          fillOpacity={entry.isCorrect ? 0.8 : 0.6}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div className={`grid ${currentSlide.type === 'boolean' ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-4'} gap-4 mt-8`}>
                  {currentSlide.content.options.map((opt: any, i: number) => (
                    <div key={i} className="flex items-center gap-3 p-4 bg-white rounded-xl shadow-sm border border-gray-100">
                      <div className={`w-4 h-4 rounded-full ${opt.isCorrect ? 'bg-green-500' : 'bg-indigo-500'}`} />
                      <span className="font-medium text-gray-700">{opt.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {currentSlide.type === 'hotspot' && (
              <div className="w-full flex-1 flex flex-col items-center">
                <div className="relative aspect-video bg-gray-100 rounded-2xl overflow-hidden border border-gray-200 w-full max-w-4xl">
                  {currentSlide.content.imageUrl && (
                    <img src={currentSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-contain" alt="Hotspot" />
                  )}
                  {/* Student Clicks */}
                  {Object.entries(responses).map(([sid, resp]: [string, any]) => (
                    <div 
                      key={sid}
                      className="absolute w-4 h-4 bg-indigo-600 rounded-full border-2 border-white shadow-lg z-20"
                      style={{
                        left: `${resp.x}%`,
                        top: `${resp.y}%`,
                        transform: 'translate(-50%, -50%)'
                      }}
                    />
                  ))}
                </div>
                <div className="mt-6 flex gap-6">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded-full bg-indigo-600" />
                    <span className="text-sm font-bold text-gray-500">Кликове на ученици ({Object.keys(responses).length})</span>
                  </div>
                </div>
              </div>
            )}

            {currentSlide.type === 'matching' && (
              <div className="w-full flex-1 flex flex-col items-center">
                <div className="grid grid-cols-2 gap-24 w-full max-w-4xl relative">
                  {/* Left Column */}
                  <div className="space-y-4">
                    {currentSlide.content.pairs?.map((pair: any) => (
                      <div key={`left-${pair.id}`} className="bg-white p-6 rounded-2xl shadow-sm border-2 border-gray-100 text-center font-bold text-xl">
                        {pair.left}
                      </div>
                    ))}
                  </div>
                  {/* Right Column - Shuffled for Host to not show answers */}
                  <div className="space-y-4">
                    {[...(currentSlide.content.pairs || [])]
                      .sort((a, b) => a.id.localeCompare(b.id)) // Stable sort first
                      .sort((a, b) => {
                        // Use slide ID as seed for pseudo-random shuffle that's stable for this slide
                        const seed = currentSlide.id || 'seed';
                        const hash = (str: string) => {
                          let h = 0;
                          for (let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
                          return h;
                        };
                        return hash(a.id + seed) - hash(b.id + seed);
                      })
                      .map((pair: any) => (
                        <div key={`right-${pair.id}`} className="bg-white p-6 rounded-2xl shadow-sm border-2 border-gray-100 text-center font-bold text-xl">
                          {pair.right}
                        </div>
                      ))}
                  </div>
                </div>
                <div className="mt-12 text-gray-400 font-bold uppercase tracking-widest">
                  Учениците свързват двойките... ({Object.keys(responses).length} отговора)
                </div>
              </div>
            )}

            {currentSlide.type === 'labeling' && (
              <div className="w-full flex-1 flex flex-col items-center">
                <div className="relative aspect-video bg-gray-100 rounded-2xl overflow-hidden border border-gray-200 w-full max-w-4xl">
                  {currentSlide.content.imageUrl && (
                    <img src={currentSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-contain" alt="Labeling" />
                  )}
                  {/* Drop Zones (Visible to Host) */}
                  {currentSlide.content.labels?.map((label: any) => (
                    <div 
                      key={`zone-${label.id}`}
                      className="absolute border-2 border-dashed border-indigo-300 bg-indigo-50/30 rounded-lg flex items-center justify-center"
                      style={{
                        left: `${label.x}%`,
                        top: `${label.y}%`,
                        width: '100px',
                        height: '40px',
                        transform: 'translate(-50%, -50%)'
                      }}
                    >
                      <div className="w-1 h-1 bg-indigo-300 rounded-full" />
                    </div>
                  ))}
                  {/* Student Progress Dots */}
                  {Object.entries(responses).map(([sid, resp]: [string, any]) => (
                    Object.entries(resp || {}).map(([labelId, pos]: [string, any]) => (
                      <div 
                        key={`${sid}-${labelId}`}
                        className="absolute w-2 h-2 bg-indigo-600 rounded-full border border-white shadow-sm z-20"
                        style={{
                          left: `${pos.x}%`,
                          top: `${pos.y}%`,
                          transform: 'translate(-50%, -50%)'
                        }}
                      />
                    ))
                  ))}
                </div>
                <div className="mt-6 flex gap-6">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded-full bg-indigo-600" />
                    <span className="text-sm font-bold text-gray-500">Позиции на етикетите ({Object.keys(responses).length} ученици)</span>
                  </div>
                </div>
              </div>
            )}

            {currentSlide.type === 'ordering' && (
              <div className="w-full max-w-2xl mx-auto space-y-3">
                {(hostOrderingPreview.length > 0 ? hostOrderingPreview : (currentSlide.content.orderingItems || [])).map((item: any) => (
                  <div key={item.id} className="bg-white border border-gray-100 rounded-xl p-4 font-bold text-gray-700 flex items-center gap-3">
                    <span className="text-indigo-400">•</span>
                    <span>{item.text}</span>
                  </div>
                ))}
                <div className="text-center text-gray-400 font-bold uppercase tracking-widest pt-4">Елементите са разбъркани за преглед (без верен ред). {Object.keys(responses).length} отговора</div>
              </div>
            )}

            {currentSlide.type === 'categorization' && (
              <div className="mx-auto w-full max-w-4xl">
                <div className="grid gap-4 md:grid-cols-3">
                  {(currentSlide.content.categories || []).map((cat: string) => (
                    <div key={cat} className="rounded-2xl border border-gray-100 bg-white p-4">
                      <h4 className="mb-3 font-black text-indigo-600">{cat}</h4>
                      <div className="flex min-h-20 items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 px-3 text-center text-sm text-slate-400">
                        Отговорите на учениците ще се обработят след изпращане.
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-5 text-center font-bold uppercase tracking-widest text-gray-400">
                  {Object.keys(responses).length > 0
                    ? `Получени отговори: ${Object.keys(responses).length}`
                    : 'Очакваме вашите отговори'}
                </div>
              </div>
            )}

            {(currentSlide.type === 'open-question' || currentSlide.type === 'free-response') && (
              <div className="w-full flex flex-col gap-4">
                <div className="flex items-center justify-end gap-3">
                  <label className="text-xs font-bold text-gray-500 uppercase">Точки за потвърден отговор</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    className="w-20 px-2 py-1 rounded-lg border border-gray-200 text-sm font-bold text-indigo-700"
                    value={manualGradePoints}
                    onChange={(e) => setManualGradePoints(Math.max(0, parseInt(e.target.value) || 0))}
                  />
                </div>
              <div className="w-full grid grid-cols-2 gap-4 overflow-y-auto max-h-[400px] p-4">
                <AnimatePresence>
                  {Object.entries(responses).map(([sid, resp]) => {
                    const responseKey = getManualResponseKey(sid);
                    const isChecked = manualAwardByResponseKey[responseKey] !== undefined;
                    const studentName = students.find((s) => s.id === sid)?.name || 'Ученик';
                    return (
                    <motion.div 
                      key={sid}
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 text-xl font-medium flex flex-col gap-4"
                    >
                      <div className="text-sm font-bold text-gray-500">{studentName}</div>
                      <div className="whitespace-pre-wrap">{String(resp)}</div>
                      <div className="flex items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
                          <input
                            type="checkbox"
                            className="rounded border-gray-300"
                            checked={isChecked}
                            onChange={(e) => toggleManualGrade(sid, e.target.checked)}
                          />
                          Верен отговор (+{manualGradePoints} т.)
                        </label>
                        <Button
                          variant="ghost"
                          className="h-10 px-3 text-sm"
                          onClick={() => setExpandedResponse({ sid, type: 'text', text: String(resp) })}
                        >
                          Увеличи
                        </Button>
                      </div>
                    </motion.div>
                  )})}
                </AnimatePresence>
                {Object.keys(responses).length === 0 && (
                  <div className="col-span-2 text-center py-20 text-gray-300 italic">
                    Очакваме отговори...
                  </div>
                )}
              </div>
              </div>
            )}
            {currentSlide.type === 'whiteboard' && (
              <div className="w-full flex-1 flex flex-col gap-4">
                {(() => {
                  const whiteboardSubmissions = Object.entries(responses)
                    .map(([sid, resp]) => {
                      const parsed = parseWhiteboardSubmission(resp);
                      if (!parsed) return null;
                      return { sid, ...parsed };
                    })
                    .filter((entry): entry is { sid: string; drawingDataUrl: string; backgroundUrl?: string } => !!entry);

                  return (
                    <>
                <div className="flex items-center justify-end gap-3">
                  <label className="text-xs font-bold text-gray-500 uppercase">Точки за потвърдена рисунка</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    className="w-20 px-2 py-1 rounded-lg border border-gray-200 text-sm font-bold text-indigo-700"
                    value={manualGradePoints}
                    onChange={(e) => setManualGradePoints(Math.max(0, parseInt(e.target.value) || 0))}
                  />
                </div>
                <div className="relative w-full aspect-video bg-white rounded-2xl border-2 border-dashed border-gray-200 flex items-center justify-center overflow-hidden">
                  {currentSlide.content.imageUrl && (
                    <img src={currentSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-cover opacity-20" alt="BG" />
                  )}
                  <div className="text-center text-gray-400 z-10">
                    <Edit2 className="w-12 h-12 mx-auto mb-4 opacity-20" />
                    <p>Учениците рисуват в момента...</p>
                    <p className="text-sm mt-2">{whiteboardSubmissions.length} изпратени рисунки</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 max-h-[280px] overflow-y-auto">
                  {whiteboardSubmissions
                    .map(({ sid, drawingDataUrl, backgroundUrl }, index) => {
                      const studentName = students.find((s) => s.id === sid)?.name || `Ученик ${index + 1}`;
                      const effectiveBackgroundUrl = backgroundUrl || currentSlide.content.imageUrl || undefined;
                      const responseKey = getManualResponseKey(sid);
                      const isChecked = manualAwardByResponseKey[responseKey] !== undefined;
                      return (
                        <div key={sid} className="bg-white rounded-xl border border-gray-200 p-2 shadow-sm flex flex-col gap-2">
                          <div className="relative w-full aspect-square rounded-lg border border-gray-100 overflow-hidden bg-white">
                            {effectiveBackgroundUrl && (
                              <img
                                src={effectiveBackgroundUrl}
                                alt=""
                                className="absolute inset-0 w-full h-full object-cover opacity-75"
                              />
                            )}
                            <img
                              src={drawingDataUrl}
                              alt={`Рисунка от ${studentName}`}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                          </div>
                          <p className="mt-2 text-xs font-semibold text-gray-600 truncate" title={studentName}>{studentName}</p>
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">
                            <input
                              type="checkbox"
                              className="rounded border-gray-300"
                              checked={isChecked}
                              onChange={(e) => toggleManualGrade(sid, e.target.checked)}
                            />
                            Вярна рисунка (+{manualGradePoints} т.)
                          </label>
                          <Button
                            variant="ghost"
                            className="h-9 px-2 text-xs"
                            onClick={() => setExpandedResponse({ sid, type: 'whiteboard', drawingDataUrl, backgroundUrl: effectiveBackgroundUrl })}
                          >
                            Увеличи
                          </Button>
                        </div>
                      );
                    })}
                  {whiteboardSubmissions.length === 0 && (
                    <div className="col-span-full text-center py-6 text-gray-400 font-medium">
                      Все още няма изпратени рисунки.
                    </div>
                  )}
                </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </Card>

        <AnimatePresence>
          {expandedResponse && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6"
              onClick={() => setExpandedResponse(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl p-6"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xl font-black text-gray-900">
                    {expandedResponse.type === 'whiteboard' ? 'Детайл на рисунка' : 'Детайл на отговор'}
                  </h3>
                  <Button variant="ghost" className="h-10 w-10 p-0" onClick={() => setExpandedResponse(null)}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>

                {expandedResponse.type === 'whiteboard' ? (
                  <div className="relative w-full aspect-video rounded-xl border border-gray-200 overflow-hidden bg-white">
                    {expandedResponse.backgroundUrl && (
                      <img src={expandedResponse.backgroundUrl} alt="" className="absolute inset-0 w-full h-full object-contain opacity-80" />
                    )}
                    {expandedResponse.drawingDataUrl && (
                      <img src={expandedResponse.drawingDataUrl} alt="Рисунка" className="absolute inset-0 w-full h-full object-contain" />
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 max-h-[70vh] overflow-auto whitespace-pre-wrap text-lg leading-relaxed">
                    {expandedResponse.text}
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};

const StudentJoin = () => {
  const [searchParams] = useSearchParams();
  const [pin, setPin] = useState(searchParams.get('pin') || '');
  const [name, setName] = useState('');
  const [step, setStep] = useState<'pin' | 'name'>(searchParams.get('pin') ? 'name' : 'pin');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleJoin = () => {
    if (step === 'pin') {
      if (pin.length === 6) setStep('name');
      else setError('Моля въведете 6-цифрен PIN');
    } else {
      if (name.trim()) {
        navigate(`/play?pin=${pin}&name=${encodeURIComponent(name)}`);
      } else {
        setError('Моля въведете име');
      }
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-indigo-600 p-4 sm:p-6">
      <Card className="w-full max-w-md p-5 sm:p-8">
        <h1 className="mb-6 text-center text-2xl font-black uppercase tracking-tight text-indigo-600 sm:mb-8 sm:text-3xl">Включи се в урока</h1>
        
        <div className="space-y-6">
          {step === 'pin' ? (
            <div>
              <label className="mb-2 block text-xs font-bold uppercase text-gray-500">Код на урока</label>
              <input 
                className="w-full h-16 text-center text-4xl font-black tracking-widest border-2 border-gray-200 rounded-xl focus:border-indigo-500 focus:ring-0"
                maxLength={6}
                value={pin || ''}
                onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Вашето Име</label>
              <input 
                className="w-full h-16 text-center text-2xl font-bold border-2 border-gray-200 rounded-xl focus:border-indigo-500 focus:ring-0"
                value={name || ''}
                onChange={e => setName(e.target.value)}
                placeholder="Име"
                autoFocus
              />
            </div>
          )}

          {error && <p className="text-red-500 text-sm text-center">{error}</p>}

          <Button className="w-full h-16 text-xl" onClick={handleJoin}>
            {step === 'pin' ? 'Напред' : 'Влез в играта'}
          </Button>
        </div>
      </Card>
    </div>
  );
};

const StudentView = () => {
  const [searchParams] = useSearchParams();
  const [currentSlide, setCurrentSlide] = useState<any>(null);
  const [submitted, setSubmitted] = useState(false);
  const [attemptNumber, setAttemptNumber] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'active' | 'closed'>('connecting');
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [openAnswer, setOpenAnswer] = useState('');
  const [presentationData, setPresentationData] = useState<Presentation | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [feedback, setFeedback] = useState<{ isCorrect: boolean | null, pointsEarned: number, totalScore: number, message?: string } | null>(null);
  const [finalLeaderboard, setFinalLeaderboard] = useState<any[] | null>(null);
  const [finalScore, setFinalScore] = useState<number | null>(null);
  const [showStudentLeaderboard, setShowStudentLeaderboard] = useState(false);
  const timerRef = useRef<any>(null);
  const ws = useRef<WebSocket | null>(null);
  const whiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardIsDrawingRef = useRef(false);
  const whiteboardPointerIdRef = useRef<number | null>(null);
  const liveWhiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveWhiteboardDrawingRef = useRef(false);
  const liveWhiteboardPointerIdRef = useRef<number | null>(null);
  const navigate = useNavigate();


  useEffect(() => {
    if (timeLeft !== null && timeLeft > 0) {
      timerRef.current = setTimeout(() => setTimeLeft(timeLeft - 1), 1000);
    } else if (timeLeft === 0) {
      setSubmitted(true);
    }
    return () => clearTimeout(timerRef.current);
  }, [timeLeft]);

  useEffect(() => {
    const pin = searchParams.get('pin');
    const name = searchParams.get('name');

    if (!pin || !name) {
      navigate('/join');
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws.current = new WebSocket(`${protocol}//${window.location.host}`);

    ws.current.onopen = () => {
      setIsConnected(true);
      ws.current?.send(JSON.stringify({ type: 'JOIN_ROOM', pin, name }));
    };

    ws.current.onclose = () => setIsConnected(false);

    ws.current.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      switch (msg.type) {
        case 'JOIN_SUCCESS':
          setStatus('waiting');
          if (msg.presentation) setPresentationData(msg.presentation);
          if (msg.avatarSeed) localStorage.setItem('avatarSeed', msg.avatarSeed);
          break;
        case 'ERROR':
          alert(msg.message);
          navigate('/join');
          break;
        case 'SLIDE_UPDATE':
          if (msg.slide) {
            setCurrentSlide(msg.slide);
            setSubmitted(false);
            setAttemptNumber(0);
            setShowHint(false);
            setFeedback(null);
            setShowStudentLeaderboard(false);
            setMultiResponses([]);
            setMatchingConnections({});
            setSelectedLeft(null);
            setOpenAnswer('');
            setStatus('active');
          } else {
            setStatus('waiting');
          }
          break;
        case 'SHOW_LEADERBOARD':
          setShowStudentLeaderboard(msg.show);
          if (msg.show) {
            setFinalScore(msg.yourScore);
            setFinalLeaderboard(msg.leaderboard);
          }
          break;
        case 'SCORE_UPDATE':
          if (typeof msg.score === 'number') {
            setFinalScore(msg.score);
            setFeedback({
              isCorrect: Number(msg.points) > 0,
              pointsEarned: Number(msg.points) || 0,
              totalScore: msg.score,
              message: Number(msg.points) > 0
                ? 'Учителят потвърди отговора и начисли точка.'
                : 'Учителят промени оценката.',
            });
          }
          break;
        case 'FEEDBACK':
          setFeedback({
            isCorrect: msg.isCorrect,
            pointsEarned: msg.pointsEarned,
            totalScore: msg.totalScore,
            message: msg.message
          });
          break;
        case 'LIVE_ACTIVITY_START':
          setLiveActivity(msg.activity || null);
          setLiveActivityResponse('');
          setLiveActivitySubmitted(false);
          break;
        case 'LIVE_ACTIVITY_END':
          setLiveActivity(null);
          setLiveActivityResponse('');
          setLiveActivitySubmitted(false);
          break;
        case 'LIVE_ACTIVITY_ACK':
          setLiveActivitySubmitted(true);
          break;
        case 'PRESENTATION_FINISHED':
          setFinalLeaderboard(msg.leaderboard);
          setFinalScore(msg.yourScore);
          setStatus('closed');
          break;
        case 'ROOM_CLOSED':
          setStatus('closed');
          break;
      }
    };

    return () => ws.current?.close();
  }, [searchParams, navigate]);

  const [multiResponses, setMultiResponses] = useState<number[]>([]);
  const [shuffledQuizOptions, setShuffledQuizOptions] = useState<Array<{ option: any; originalIndex: number }>>([]);
  const [matchingConnections, setMatchingConnections] = useState<Record<string, string>>({});
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [orderingResponse, setOrderingResponse] = useState<{ id: string; text: string }[]>([]);
  const [draggedOrderingIndex, setDraggedOrderingIndex] = useState<number | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [categorizationResponse, setCategorizationResponse] = useState<Record<string, string>>({});
  const [whiteboardTool, setWhiteboardTool] = useState<'pen' | 'eraser'>('pen');
  const [whiteboardColor, setWhiteboardColor] = useState('#4f46e5');
  const [whiteboardLineWidth, setWhiteboardLineWidth] = useState(3);
  const [whiteboardHistory, setWhiteboardHistory] = useState<string[]>([]);
  const [whiteboardHistoryIndex, setWhiteboardHistoryIndex] = useState(-1);
  const [liveActivity, setLiveActivity] = useState<LiveActivityStudent | null>(null);
  const [liveActivityResponse, setLiveActivityResponse] = useState('');
  const [liveActivitySubmitted, setLiveActivitySubmitted] = useState(false);
  const [liveWhiteboardColor, setLiveWhiteboardColor] = useState('#4f46e5');
  const [liveWhiteboardLineWidth, setLiveWhiteboardLineWidth] = useState(4);

  const submitResponse = (response: any) => {
    if (!ws.current || ws.current.readyState !== WebSocket.OPEN || submitted) return;
    ws.current.send(JSON.stringify({ type: 'SUBMIT_RESPONSE', response }));
    setAttemptNumber((count) => count + 1);
    setSubmitted(true);
  };

  const moveOrderingItem = (index: number, offset: number) => {
    const nextIndex = index + offset;
    if (submitted || nextIndex < 0 || nextIndex >= orderingResponse.length) return;
    const next = [...orderingResponse];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    setOrderingResponse(next);
    setDraggedOrderingIndex(null);
  };

  const retryQuestion = () => {
    setFeedback(null);
    setSubmitted(false);
    setShowHint(true);
    setMultiResponses([]);
    setMatchingConnections({});
    setSelectedLeft(null);
    setOpenAnswer('');
    setLabelPositions({});
    setSelectedLabelId(null);
    setCategorizationResponse({});
    setOrderingResponse([]);
  };

  const submitLiveActivityResponse = (response: string) => {
    if (!liveActivity || !ws.current || ws.current.readyState !== WebSocket.OPEN) return;
    const normalized = response.trim();
    if (!normalized) return;
    ws.current.send(JSON.stringify({
      type: 'STUDENT_ACTIVITY_RESPONSE',
      activityId: liveActivity.id,
      response: normalized
    }));
    setLiveActivityResponse(normalized);
    setLiveActivitySubmitted(true);
  };

  const initializeLiveWhiteboardCanvas = () => {
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas) return;
    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = liveWhiteboardColor;
    ctx.lineWidth = liveWhiteboardLineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const getLiveWhiteboardPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  };

  const startLiveWhiteboardDraw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    if (liveWhiteboardPointerIdRef.current !== null && liveWhiteboardPointerIdRef.current !== event.pointerId) return;
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas || liveActivitySubmitted) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(event.pointerId);
    liveWhiteboardPointerIdRef.current = event.pointerId;
    const point = getLiveWhiteboardPoint(event);
    liveWhiteboardDrawingRef.current = true;
    ctx.beginPath();
    ctx.strokeStyle = liveWhiteboardColor;
    ctx.lineWidth = event.pointerType === 'touch' ? Math.max(liveWhiteboardLineWidth, 4) : liveWhiteboardLineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(point.x, point.y);
  };

  const moveLiveWhiteboardDraw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas || !liveWhiteboardDrawingRef.current || liveActivitySubmitted || liveWhiteboardPointerIdRef.current !== event.pointerId) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const point = getLiveWhiteboardPoint(event);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  };

  const stopLiveWhiteboardDraw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (liveWhiteboardPointerIdRef.current !== event.pointerId) return;
    const canvas = liveWhiteboardCanvasRef.current;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    liveWhiteboardPointerIdRef.current = null;
    liveWhiteboardDrawingRef.current = false;
  };

  const clearLiveWhiteboard = () => {
    initializeLiveWhiteboardCanvas();
  };

  const submitLiveWhiteboard = () => {
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas) return;
    submitLiveActivityResponse(canvas.toDataURL('image/png'));
  };

  const toggleMulti = (idx: number) => {
    setMultiResponses(prev => 
      prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]
    );
  };

  const [labelPositions, setLabelPositions] = useState<Record<string, { x: number, y: number }>>({});
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const placeLabelNearTarget = (labelId: string, centerX: number, centerY: number, labelWidth = 112, labelHeight = 48) => {
    const container = document.getElementById('student-label-container');
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const rawX = Math.max(0, Math.min(100, ((centerX - rect.left) / rect.width) * 100));
    const rawY = Math.max(0, Math.min(100, ((centerY - rect.top) / rect.height) * 100));
    const zones = currentSlide?.content.labels || [];
    const nearest = zones.map((zone: any) => {
      const zoneX = rect.left + (zone.x / 100) * rect.width;
      const zoneY = rect.top + (zone.y / 100) * rect.height;
      const dx = centerX - zoneX;
      const dy = centerY - zoneY;
      const withinExpandedZone =
        Math.abs(dx) <= 50 + labelWidth / 2 + 20 &&
        Math.abs(dy) <= 20 + labelHeight / 2 + 20;
      return { zone, dx, dy, withinExpandedZone, distance: Math.hypot(dx, dy) };
    }).sort((a: any, b: any) => a.distance - b.distance)[0];
    const x = nearest?.withinExpandedZone ? nearest.zone.x : Math.round(rawX / 2) * 2;
    const y = nearest?.withinExpandedZone ? nearest.zone.y : Math.round(rawY / 2) * 2;
    setLabelPositions((prev) => ({ ...prev, [labelId]: { x, y } }));
    setSelectedLabelId(null);
  };
  const [shuffledRightItems, setShuffledRightItems] = useState<any[]>([]);

  const saveWhiteboardSnapshot = (canvas: HTMLCanvasElement) => {
    try {
      const snapshot = canvas.toDataURL('image/png');
      const next = whiteboardHistory.slice(0, whiteboardHistoryIndex + 1);
      if (next[next.length - 1] === snapshot) return;
      const cappedHistory = [...next, snapshot].slice(-30);
      setWhiteboardHistory(cappedHistory);
      setWhiteboardHistoryIndex(cappedHistory.length - 1);
    } catch (error) {
      console.warn('Unable to save whiteboard snapshot', error);
    }
  };

  const drawWhiteboardSnapshot = (snapshot: string) => {
    const canvas = whiteboardCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const image = new Image();
    image.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    };
    image.src = snapshot;
  };

  useEffect(() => {
    if (currentSlide?.type === 'quiz-single' || currentSlide?.type === 'quiz-multi') {
      const options = Array.isArray(currentSlide.content.options)
        ? currentSlide.content.options.map((option: any, originalIndex: number) => ({ option, originalIndex }))
        : [];
      for (let i = options.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [options[i], options[j]] = [options[j], options[i]];
      }
      setShuffledQuizOptions(options);
    } else {
      setShuffledQuizOptions([]);
    }
    if (currentSlide?.type === 'labeling') {
      setLabelPositions({});
      setSelectedLabelId(null);
    }
    if (currentSlide?.type === 'matching' && currentSlide.content.pairs) {
      const items = currentSlide.content.pairs.map((p: any) => ({ id: p.id, text: p.right }));
      // Fisher-Yates shuffle
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
      setShuffledRightItems(items);
    }
    if (currentSlide?.type === 'ordering') {
      const items = [...(currentSlide.content.orderingItems || [])];
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
      setOrderingResponse(items);
      setDraggedOrderingIndex(null);
    }
    if (currentSlide?.type === 'categorization') {
      setSelectedCategory((currentSlide.content.categories || [])[0] || null);
      setCategorizationResponse({});
    }
    if (currentSlide?.type === 'whiteboard') {
      setWhiteboardTool('pen');
      whiteboardIsDrawingRef.current = false;
      whiteboardPointerIdRef.current = null;
      setWhiteboardHistory([]);
      setWhiteboardHistoryIndex(-1);
      requestAnimationFrame(() => {
        const canvas = whiteboardCanvasRef.current;
        if (!canvas) return;
        if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
          canvas.width = canvas.clientWidth;
          canvas.height = canvas.clientHeight;
        }
        saveWhiteboardSnapshot(canvas);
      });
    }
  }, [currentSlide]);

  useEffect(() => {
    if (liveActivity?.type !== 'whiteboard' || liveActivitySubmitted) return;
    requestAnimationFrame(() => initializeLiveWhiteboardCanvas());
  }, [liveActivity, liveActivitySubmitted]);

  useEffect(() => {
    if (liveActivity?.type !== 'whiteboard') return;
    const canvas = liveWhiteboardCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = liveWhiteboardColor;
    ctx.lineWidth = liveWhiteboardLineWidth;
  }, [liveActivity, liveWhiteboardColor, liveWhiteboardLineWidth]);

  if (status === 'closed') {
    return (
      <div className="h-screen bg-gray-900 text-white flex flex-col items-center justify-center p-8 text-center">
        <motion.div 
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-white/10 backdrop-blur-xl p-12 rounded-[3rem] border border-white/20 shadow-2xl max-w-lg w-full"
        >
          <Trophy className="w-24 h-24 mb-6 text-yellow-400 mx-auto" />
          <h1 className="text-4xl font-black mb-2">Край на урока!</h1>
          <p className="text-indigo-200 text-xl mb-8">Страхотна работа!</p>
          
          <div className="bg-indigo-600/50 p-8 rounded-3xl mb-12">
            <div className="text-sm font-bold text-indigo-200 uppercase tracking-widest mb-2">Твоят резултат</div>
            <div className="text-6xl font-black">{finalScore || 0}</div>
            <div className="text-indigo-200 mt-2 font-bold">точки</div>
          </div>

          {finalLeaderboard && (
            <div className="space-y-3 text-left mb-8">
              <h3 className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-4">Топ 3 в класа</h3>
              {finalLeaderboard.slice(0, 3).map((s, i) => (
                <div key={i} className="flex items-center justify-between p-4 bg-white/5 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-3">
                    <span className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${i === 0 ? 'bg-yellow-400 text-yellow-900' : i === 1 ? 'bg-gray-300 text-gray-800' : 'bg-orange-400 text-orange-900'}`}>
                      {i + 1}
                    </span>
                    <span className="font-bold">{s.name}</span>
                  </div>
                  <span className="font-black text-indigo-400">{s.score}</span>
                </div>
              ))}
            </div>
          )}

          <Button className="w-full min-h-14 text-base sm:h-16 sm:text-xl" title="Към началния екран" aria-label="Към началния екран" onClick={() => navigate('/join')}><ChevronLeft className="h-5 w-5" /><span className="sm:hidden">Начало</span><span className="hidden sm:inline">Към началния екран</span></Button>
        </motion.div>
      </div>
    );
  }

  if (status === 'connecting') {
    return (
      <div className="h-screen bg-indigo-600 text-white flex flex-col items-center justify-center p-8 text-center">
        <Loader2 className="w-16 h-16 animate-spin mb-6" />
        <h1 className="text-3xl font-bold mb-2">Свързване...</h1>
      </div>
    );
  }

  if (status === 'waiting') {
    return (
      <div className="h-screen bg-indigo-600 text-white flex flex-col items-center justify-center p-8 text-center">
        <Loader2 className="w-16 h-16 animate-spin mb-6 opacity-50" />
        <h1 className="text-3xl font-bold mb-2">Готови ли сте?</h1>
        <p className="text-indigo-200">Изчакайте учителя да започне презентацията...</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen h-[100dvh] flex-col bg-gray-50">
      {presentationData?.globalBackgroundImage && (
        <div 
          className="fixed inset-0 opacity-10 pointer-events-none"
          style={{ backgroundImage: `url(${presentationData.globalBackgroundImage})`, backgroundSize: 'cover' }}
        />
      )}
      <header className="relative z-10 flex items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-2 sm:p-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className={`h-2 w-2 shrink-0 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500 animate-pulse'}`} role="status" aria-label={isConnected ? 'Свързан' : 'Възстановява връзката'} />
          <img src={getAvatarUrl(localStorage.getItem('avatarSeed') || searchParams.get('name') || 'user')} className="h-8 w-8 shrink-0" alt="" />
          <span className="max-w-[34vw] truncate text-sm font-bold text-indigo-600 sm:max-w-none sm:text-base">{searchParams.get('name')}</span>
          {timeLeft !== null && <div className={`shrink-0 text-base font-black sm:text-lg ${timeLeft < 10 ? 'text-red-500' : 'text-indigo-600'}`}>{timeLeft}s</div>}
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {currentSlide && (
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-full sm:h-auto sm:w-auto sm:px-3 sm:py-1 ${['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(currentSlide.type) || (currentSlide.type === 'open-question' && String(currentSlide.content.expectedAnswer || '').trim()) ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}
              aria-live="polite"
              aria-label={(['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(currentSlide.type) || (currentSlide.type === 'open-question' && String(currentSlide.content.expectedAnswer || '').trim())) ? 'Автоматично точкуване' : 'Проверка от учител'}
              title={(['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(currentSlide.type) || (currentSlide.type === 'open-question' && String(currentSlide.content.expectedAnswer || '').trim())) ? 'Автоматично точкуване' : 'Проверка от учител'}
            >
              {(['quiz-single', 'quiz-multi', 'boolean', 'hotspot', 'labeling', 'matching', 'ordering', 'categorization'].includes(currentSlide.type) || (currentSlide.type === 'open-question' && String(currentSlide.content.expectedAnswer || '').trim()))
                ? <><CheckCircle2 className="h-4 w-4 sm:hidden" /><span className="hidden text-[11px] font-bold uppercase tracking-wider sm:inline">Автоматично точкуване</span></>
                : <><MessageSquare className="h-4 w-4 sm:hidden" /><span className="hidden text-[11px] font-bold uppercase tracking-wider sm:inline">Проверка от учител</span></>}
            </div>
          )}
          <div className="hidden rounded-full bg-gray-100 px-3 py-1 text-xs font-bold uppercase text-gray-500 sm:block">В сесия</div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col overflow-y-auto p-3 transition-colors sm:p-6"
        style={{ backgroundColor: currentSlide.content.backgroundColor || '#ffffff' }}
      >
        {currentSlide.content.learningGoal && (
          <div className="relative z-10 mb-4 rounded-xl border border-indigo-100 bg-white/90 px-4 py-3 text-sm shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">Цел на задачата</div>
            <div className="font-semibold text-gray-800">{currentSlide.content.learningGoal}</div>
          </div>
        )}
        {presentationData?.globalBackgroundImage && (
          <div 
            className="absolute inset-0 opacity-15 pointer-events-none"
            style={{ backgroundImage: `url(${presentationData.globalBackgroundImage})`, backgroundSize: 'cover' }}
          />
        )}

        {liveActivity && (
          <div className="mb-4 relative z-20">
            <Card className="p-4 border-indigo-100 bg-indigo-50/80">
              <div className="text-xs font-bold text-indigo-500 uppercase tracking-widest mb-2">Live активност</div>
              <p className="text-sm font-bold text-gray-900 mb-3">{liveActivity.question}</p>
              {liveActivity.type === 'poll' ? (
                <div className="flex flex-wrap gap-2">
                  {(liveActivity.options || []).map((option) => (
                    <button
                      key={option}
                      disabled={liveActivitySubmitted}
                      onClick={() => submitLiveActivityResponse(option)}
                      className={`px-3 py-2 rounded-xl border-2 text-sm font-bold ${liveActivityResponse === option ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-indigo-200 bg-white text-indigo-700'} ${liveActivitySubmitted ? 'opacity-70 cursor-not-allowed' : ''}`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              ) : liveActivity.type === 'whiteboard' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-white/80 px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      {['#4f46e5', '#ef4444', '#10b981', '#111827'].map((color) => (
                        <button
                          key={color}
                          type="button"
                          disabled={liveActivitySubmitted}
                          onClick={() => setLiveWhiteboardColor(color)}
                          className={`w-6 h-6 rounded-full border-2 ${liveWhiteboardColor === color ? 'border-gray-900 scale-110' : 'border-white shadow'}`}
                          style={{ backgroundColor: color }}
                          aria-label={`Цвят ${color}`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2 min-w-[140px]">
                      <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Размер</span>
                      <input
                        type="range"
                        min="2"
                        max="12"
                        value={liveWhiteboardLineWidth}
                        onChange={(e) => setLiveWhiteboardLineWidth(parseInt(e.target.value))}
                        disabled={liveActivitySubmitted}
                        className="flex-1 accent-indigo-600"
                        aria-label="Дебелина на live четката"
                      />
                    </div>
                  </div>
                  <canvas
                    ref={liveWhiteboardCanvasRef}
                    className={`w-full h-52 rounded-xl border-2 border-indigo-200 bg-white touch-none ${liveActivitySubmitted ? 'opacity-70' : 'cursor-crosshair'}`}
                    onPointerDown={startLiveWhiteboardDraw}
                    onPointerMove={moveLiveWhiteboardDraw}
                    onPointerUp={stopLiveWhiteboardDraw}
                    onPointerCancel={stopLiveWhiteboardDraw}
                    onPointerLeave={stopLiveWhiteboardDraw}
                  />
                  <div className="flex items-center justify-end gap-2">
                    <Button className="px-4 py-2" variant="secondary" disabled={liveActivitySubmitted} onClick={clearLiveWhiteboard}>
                      Изчисти
                    </Button>
                    <Button className="min-h-11 px-3 py-2 sm:px-4" disabled={liveActivitySubmitted} onClick={submitLiveWhiteboard} title="Изпрати рисунката" aria-label="Изпрати рисунката">
                      <Send className="h-4 w-4" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати рисунка</span>
                    </Button>
                  </div>
                  <p className="text-[11px] text-gray-500 font-medium">Съвет: с един пръст рисуваш, с два пръста преместваш страницата.</p>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    className="flex-1 border-2 border-indigo-200 rounded-xl px-3 py-2 text-sm focus:border-indigo-500 focus:ring-0"
                    placeholder={liveActivity.type === 'wordcloud' ? 'Напиши дума' : 'Напиши кратък свободен отговор'}
                    value={liveActivityResponse}
                    disabled={liveActivitySubmitted}
                    onChange={(e) => setLiveActivityResponse(e.target.value)}
                  />
                  <Button
                    className="px-4 py-2"
                    disabled={liveActivitySubmitted || !liveActivityResponse.trim()}
                    onClick={() => submitLiveActivityResponse(liveActivityResponse)}
                  >
                    Изпрати
                  </Button>
                </div>
              )}
              {liveActivitySubmitted && (
                <p className="text-xs font-semibold text-emerald-600 mt-2">Отговорът е изпратен.</p>
              )}
            </Card>
          </div>
        )}

        {showStudentLeaderboard ? (
          <div className="flex-1 flex flex-col items-center justify-center">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-white p-8 rounded-[3rem] shadow-2xl border border-gray-100 max-w-md w-full text-center"
            >
              <Award className="w-20 h-20 text-yellow-500 mx-auto mb-6" />
              <h2 className="text-3xl font-black mb-2 text-gray-900 uppercase tracking-tighter">Твоят резултат</h2>
              <div className="text-6xl font-black text-indigo-600 mb-8">{finalScore || 0}</div>
              
              {finalLeaderboard && (
                <div className="space-y-3 text-left">
                  <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-4">Топ в класа</h3>
                  {finalLeaderboard.slice(0, 3).map((s, i) => (
                    <div key={i} className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                      <div className="flex items-center gap-3">
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${i === 0 ? 'bg-yellow-400 text-yellow-900' : 'bg-gray-200 text-gray-600'}`}>
                          {i + 1}
                        </span>
                        <span className="font-bold text-gray-700">{s.name}</span>
                      </div>
                      <span className="font-black text-indigo-600">{s.score}</span>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </div>
        ) : (
          <>
            <h1 
              className="font-bold text-center mb-8 relative z-20"
              style={{ 
                fontSize: `${currentSlide.content.titleSize ? currentSlide.content.titleSize / 1.5 : 24}px`,
                color: currentSlide.content.titleColor || '#000000'
              }}
            >
              {currentSlide.content.title}
            </h1>

            <div className="flex-1 flex flex-col relative z-20">
              {['title', 'text-image', 'video'].includes(currentSlide.type) ? (
            <div className="flex-1 flex items-center justify-center text-center text-gray-500">
            <div className="flex flex-col items-center gap-4">
              <Layout className="w-12 h-12 opacity-20" />
              <p className="text-lg italic">Вижте екрана на учителя за съдържанието.</p>
            </div>
          </div>
        ) : currentSlide.type === 'quiz-single' ? (
          <div className="grid grid-cols-1 gap-4 flex-1">
            {(shuffledQuizOptions.length > 0 ? shuffledQuizOptions : (currentSlide.content.options || []).map((opt: any, originalIndex: number) => ({ option: opt, originalIndex }))).map(({ option, originalIndex }) => (
              <button
                key={originalIndex}
                disabled={submitted}
                onClick={() => submitResponse(originalIndex)}
                className={`h-20 text-xl font-bold rounded-2xl border-b-4 transition-all active:translate-y-1 active:border-b-0 ${
                  submitted 
                    ? 'bg-gray-100 border-gray-200 text-gray-400' 
                    : 'bg-white border-gray-200 hover:bg-indigo-50 hover:border-indigo-200 text-gray-800 shadow-sm'
                }`}
              >
                {option.text}
              </button>
            ))}
          </div>
        ) : currentSlide.type === 'boolean' ? (
          <div className="grid grid-cols-1 gap-4 flex-1">
            {currentSlide.content.options.map((opt: any, i: number) => (
              <button
                key={i}
                disabled={submitted}
                onClick={() => submitResponse(i)}
                className={`h-20 text-xl font-bold rounded-2xl border-b-4 transition-all active:translate-y-1 active:border-b-0 ${
                  submitted 
                    ? 'bg-gray-100 border-gray-200 text-gray-400' 
                    : 'bg-white border-gray-200 hover:bg-indigo-50 hover:border-indigo-200 text-gray-800 shadow-sm'
                }`}
              >
                {opt.text}
              </button>
            ))}
          </div>
        ) : currentSlide.type === 'quiz-multi' ? (
          <div className="flex flex-col gap-4 flex-1">
            <div className="grid grid-cols-1 gap-4">
              {(shuffledQuizOptions.length > 0 ? shuffledQuizOptions : (currentSlide.content.options || []).map((opt: any, originalIndex: number) => ({ option: opt, originalIndex }))).map(({ option, originalIndex }) => (
                <button
                  key={originalIndex}
                  disabled={submitted}
                  onClick={() => toggleMulti(originalIndex)}
                  className={`h-20 text-xl font-bold rounded-2xl border-b-4 transition-all ${
                    submitted 
                      ? 'bg-gray-100 border-gray-200 text-gray-400' 
                      : multiResponses.includes(originalIndex)
                        ? 'bg-indigo-600 border-indigo-800 text-white'
                        : 'bg-white border-gray-200 text-gray-800 shadow-sm'
                  }`}
                >
                  {option.text}
                </button>
              ))}
            </div>
            {!submitted && (
              <Button 
                className="h-16 text-xl mt-4" 
                onClick={() => submitResponse(multiResponses)}
                disabled={multiResponses.length === 0}
              >
                <Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати отговорите</span>
              </Button>
            )}
          </div>
        ) : currentSlide.type === 'hotspot' ? (
          <div className="flex-1 flex flex-col gap-4">
            <p className="text-center text-gray-500 font-medium">Докоснете вярната област на картинката</p>
            <div className="relative flex-1 bg-white rounded-3xl border-2 border-gray-200 overflow-hidden">
              {currentSlide.content.imageUrl && (
                <img 
                  src={currentSlide.content.imageUrl} 
                  className="w-full h-full object-contain" 
                  alt="Hotspot"
                  onClick={(e) => {
                    if (submitted) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = ((e.clientX - rect.left) / rect.width) * 100;
                    const y = ((e.clientY - rect.top) / rect.height) * 100;
                    submitResponse({ x, y });
                  }}
                />
              )}
            </div>
          </div>
        ) : (currentSlide.type === 'open-question' || currentSlide.type === 'free-response') ? (
          <div className="flex-1 flex flex-col gap-4">
            <p className="text-center text-gray-500 font-medium">
              {currentSlide.type === 'open-question' ? 'Кратък отговор' : 'Свободен отговор'}
            </p>
            <textarea 
              disabled={submitted}
              className="flex-1 p-6 text-xl border-2 border-gray-200 rounded-3xl focus:border-indigo-500 focus:ring-0 resize-none"
              placeholder={currentSlide.content.placeholder || "Напишете вашия отговор тук..."}
              value={openAnswer || ''}
              onChange={e => setOpenAnswer(e.target.value)}
            />
            {!submitted && (
              <Button 
                className="h-16 text-xl" 
                onClick={() => submitResponse(openAnswer)}
                disabled={!openAnswer.trim()}
              >
                <Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати отговора</span>
              </Button>
            )}
          </div>
        ) : currentSlide.type === 'whiteboard' ? (
          <div className="flex-1 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white/80 border border-gray-200 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">Цвят</span>
                {['#4f46e5', '#ef4444', '#10b981', '#f59e0b', '#111827'].map((color) => (
                  <button
                    key={color}
                    type="button"
                    disabled={submitted}
                    onClick={() => setWhiteboardColor(color)}
                    className={`w-7 h-7 rounded-full border-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${whiteboardColor === color ? 'border-gray-900 scale-110' : 'border-white shadow'}`}
                    style={{ backgroundColor: color }}
                    aria-label={`Избери цвят ${color}`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant={whiteboardTool === 'pen' ? 'primary' : 'secondary'}
                  className="h-10 px-3"
                  disabled={submitted}
                  onClick={() => setWhiteboardTool('pen')}
                >
                  ✏️ Писец
                </Button>
                <Button
                  variant={whiteboardTool === 'eraser' ? 'primary' : 'secondary'}
                  className="h-10 px-3"
                  disabled={submitted}
                  onClick={() => setWhiteboardTool('eraser')}
                >
                  🧽 Гума
                </Button>
              </div>

              <div className="flex items-center gap-2 min-w-[180px]">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">Дебелина</span>
                <input
                  type="range"
                  min="1"
                  max="12"
                  value={whiteboardLineWidth}
                  onChange={(e) => setWhiteboardLineWidth(parseInt(e.target.value))}
                  disabled={submitted}
                  className="flex-1 accent-indigo-600"
                  aria-label="Дебелина на четката"
                />
                <span className="text-xs font-bold text-indigo-600 w-6 text-right">{whiteboardLineWidth}</span>
              </div>

              <div className="flex items-center gap-1">
                {[2, 4, 7, 10].map((size) => (
                  <button
                    key={size}
                    type="button"
                    disabled={submitted}
                    onClick={() => setWhiteboardLineWidth(size)}
                    className={`h-8 px-2 rounded-lg border text-xs font-bold transition ${whiteboardLineWidth === size ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-500'}`}
                  >
                    {size}px
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  className="h-10 w-10 p-0"
                  disabled={submitted || whiteboardHistoryIndex <= 0}
                  aria-label="Отмени последния щрих"
                  title="Назад"
                  onClick={() => {
                    const nextIndex = whiteboardHistoryIndex - 1;
                    const snapshot = whiteboardHistory[nextIndex];
                    if (nextIndex < 0 || !snapshot) return;
                    drawWhiteboardSnapshot(snapshot);
                    setWhiteboardHistoryIndex(nextIndex);
                  }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="secondary"
                  className="h-10 w-10 p-0"
                  disabled={submitted || whiteboardHistoryIndex >= whiteboardHistory.length - 1}
                  aria-label="Върни отменения щрих"
                  title="Напред"
                  onClick={() => {
                    const nextIndex = whiteboardHistoryIndex + 1;
                    const snapshot = whiteboardHistory[nextIndex];
                    if (!snapshot) return;
                    drawWhiteboardSnapshot(snapshot);
                    setWhiteboardHistoryIndex(nextIndex);
                  }}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
                <Button
                  variant="secondary"
                  className="h-10 w-10 p-0"
                  disabled={submitted}
                  aria-label="Изчисти рисунката"
                  title="Изчисти"
                  onClick={() => {
                    const canvas = whiteboardCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return;
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    saveWhiteboardSnapshot(canvas);
                  }}
                >
                  <Eraser className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <p className="text-xs text-gray-500 font-medium">
              Телефон: рисувай с един пръст. Избери „Гума“ за изтриване на части от рисунката.
            </p>

            <div className="flex-1 bg-white rounded-3xl border-2 border-gray-200 relative overflow-hidden">
              {currentSlide.content.imageUrl && (
                <img src={currentSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-cover opacity-30" alt="BG" />
              )}
              <canvas 
                ref={whiteboardCanvasRef}
                className="absolute inset-0 w-full h-full cursor-crosshair touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                tabIndex={0}
                aria-label="Поле за рисуване"
                onPointerDown={(e) => {
                  if (submitted) return;
                  if (whiteboardPointerIdRef.current !== null && whiteboardPointerIdRef.current !== e.pointerId) return;
                  const canvas = e.currentTarget;
                  const rect = canvas.getBoundingClientRect();
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  canvas.setPointerCapture(e.pointerId);
                  whiteboardPointerIdRef.current = e.pointerId;
                  
                  // Set canvas internal resolution if not set
                  if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
                    canvas.width = canvas.clientWidth;
                    canvas.height = canvas.clientHeight;
                  }

                  ctx.beginPath();
                  ctx.lineWidth = e.pointerType === 'touch' ? Math.max(whiteboardLineWidth, 4) : whiteboardLineWidth;
                  ctx.lineCap = 'round';
                  ctx.lineJoin = 'round';
                  ctx.globalCompositeOperation = whiteboardTool === 'eraser' ? 'destination-out' : 'source-over';
                  ctx.strokeStyle = whiteboardColor;
                  ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                  whiteboardIsDrawingRef.current = true;
                }}
                onPointerMove={(e) => {
                  const canvas = e.currentTarget;
                  if (!whiteboardIsDrawingRef.current || whiteboardPointerIdRef.current !== e.pointerId || submitted) return;
                  const rect = canvas.getBoundingClientRect();
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return;
                  ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                  ctx.stroke();
                }}
                onPointerUp={(e) => {
                  const canvas = e.currentTarget;
                  if (whiteboardPointerIdRef.current !== e.pointerId) return;
                  if (canvas.hasPointerCapture(e.pointerId)) {
                    canvas.releasePointerCapture(e.pointerId);
                  }
                  whiteboardPointerIdRef.current = null;
                  if (whiteboardIsDrawingRef.current) {
                    whiteboardIsDrawingRef.current = false;
                    saveWhiteboardSnapshot(canvas);
                  }
                }}
                onPointerCancel={(e) => {
                  const canvas = e.currentTarget;
                  if (whiteboardPointerIdRef.current !== e.pointerId) return;
                  if (canvas.hasPointerCapture(e.pointerId)) {
                    canvas.releasePointerCapture(e.pointerId);
                  }
                  whiteboardPointerIdRef.current = null;
                  if (whiteboardIsDrawingRef.current) {
                    whiteboardIsDrawingRef.current = false;
                    saveWhiteboardSnapshot(canvas);
                  }
                }}
                onPointerLeave={(e) => {
                  const canvas = e.currentTarget;
                  if (whiteboardPointerIdRef.current !== e.pointerId) return;
                  if (whiteboardIsDrawingRef.current) {
                    whiteboardIsDrawingRef.current = false;
                    whiteboardPointerIdRef.current = null;
                    saveWhiteboardSnapshot(canvas);
                  }
                }}
                onKeyDown={(e) => {
                  if (submitted) return;
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                    e.preventDefault();
                    const nextIndex = e.shiftKey ? whiteboardHistoryIndex + 1 : whiteboardHistoryIndex - 1;
                    const snapshot = whiteboardHistory[nextIndex];
                    if (!snapshot) return;
                    drawWhiteboardSnapshot(snapshot);
                    setWhiteboardHistoryIndex(nextIndex);
                  }
                }}
              />
            </div>
            {!submitted && (
              <Button
                className="h-16 text-xl"
                onClick={() => {
                  const canvas = whiteboardCanvasRef.current;
                  if (!canvas) return;
                  try {
                    submitResponse({
                      drawingDataUrl: canvas.toDataURL('image/png'),
                      backgroundUrl: currentSlide.content.imageUrl || undefined
                    });
                  } catch (err) {
                    console.error('Whiteboard export failed', err);
                    alert('Не успяхме да изпратим рисунката. Опитайте отново.');
                  }
                }}
              >
                <Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати рисунката</span>
              </Button>
            )}
          </div>
        ) : currentSlide.type === 'matching' ? (
          <div className="flex-1 flex flex-col gap-6">
            <p className="text-center text-gray-500 font-medium">Свържете двойките, като изберете елемент отляво и след това отдясно</p>
            
            <div className="flex-1 grid grid-cols-2 gap-8 relative">
              {/* Left Column */}
              <div className="space-y-3">
                {currentSlide.content.pairs?.map((pair: any) => (
                  <button
                    key={`left-${pair.id}`}
                    disabled={submitted}
                    onClick={() => setSelectedLeft(pair.id)}
                    className={`w-full p-4 rounded-xl border-2 font-bold transition-all ${
                      selectedLeft === pair.id 
                        ? 'border-indigo-600 bg-indigo-50 shadow-md' 
                        : matchingConnections[pair.id]
                          ? 'border-green-200 bg-green-50 text-green-700'
                          : 'border-gray-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    {pair.left}
                  </button>
                ))}
              </div>

              {/* Right Column */}
              <div className="space-y-3">
                {shuffledRightItems.map((item: any) => {
                  const isConnected = Object.values(matchingConnections).includes(item.id);
                  const connectedToId = Object.keys(matchingConnections).find(key => matchingConnections[key] === item.id);

                  return (
                    <button
                      key={`right-${item.id}`}
                      disabled={submitted || !selectedLeft}
                      onClick={() => {
                        if (!selectedLeft) return;
                        setMatchingConnections(prev => ({ ...prev, [selectedLeft]: item.id }));
                        setSelectedLeft(null);
                      }}
                      className={`w-full p-4 rounded-xl border-2 font-bold transition-all ${
                        isConnected 
                          ? 'border-green-500 bg-green-600 text-white shadow-lg' 
                          : 'border-gray-200 bg-white hover:border-indigo-300'
                      }`}
                    >
                      {item.text}
                    </button>
                  );
                })}
              </div>

              {/* Reset Button */}
              {!submitted && Object.keys(matchingConnections).length > 0 && (
                <button 
                  className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-xs font-bold text-indigo-600 hover:underline"
                  onClick={() => {
                    setMatchingConnections({});
                    setSelectedLeft(null);
                  }}
                >
                  Изчисти връзките
                </button>
              )}
            </div>

            {!submitted && (
              <Button 
                className="h-16 text-xl" 
                onClick={() => submitResponse(matchingConnections)}
                disabled={Object.keys(matchingConnections).length < (currentSlide.content.pairs?.length || 0)}
              >
                <Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати отговорите</span>
              </Button>
            )}
          </div>
        
        ) : currentSlide.type === 'ordering' ? (
          <div className="flex-1 flex flex-col gap-6">
            <p className="text-center text-gray-500 font-medium">Подредете елементите в правилен ред</p>
            {!submitted && (
              <div className="flex items-center justify-center gap-3">
                <Button variant="secondary" className="px-4 py-2" onClick={() => {
                  const next = [...orderingResponse];
                  for (let i = next.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [next[i], next[j]] = [next[j], next[i]];
                  }
                  setOrderingResponse(next);
                  setDraggedOrderingIndex(null);
                }}>
                  Разбъркай
                </Button>
                <div className="text-xs font-bold text-gray-400 uppercase tracking-widest">{orderingResponse.length} елемента</div>
              </div>
            )}
            <div className="space-y-3">
              {orderingResponse.map((item, idx) => (
                <div
                  key={item.id}
                  draggable={!submitted}
                  onDragStart={() => {
                    if (submitted) return;
                    setDraggedOrderingIndex(idx);
                  }}
                  onDragOver={(e) => {
                    if (submitted) return;
                    e.preventDefault();
                  }}
                  onDrop={() => {
                    if (submitted || draggedOrderingIndex === null || draggedOrderingIndex === idx) return;
                    const next = [...orderingResponse];
                    const [moved] = next.splice(draggedOrderingIndex, 1);
                    next.splice(idx, 0, moved);
                    setOrderingResponse(next);
                    setDraggedOrderingIndex(idx);
                  }}
                  onDragEnd={() => setDraggedOrderingIndex(null)}
                  className={`bg-white p-4 rounded-xl border flex items-center gap-3 transition ${draggedOrderingIndex === idx ? 'border-indigo-300 shadow-sm' : 'border-gray-100'} ${submitted ? '' : 'cursor-grab active:cursor-grabbing'}`}
                >
                  <span className="w-6 shrink-0 text-center font-black text-indigo-400">{idx + 1}</span>
                  <div className="min-w-0 flex-1 font-semibold text-gray-700">{item.text}</div>
                  {!submitted && <span className="hidden text-xs font-bold uppercase tracking-wider text-gray-400 sm:inline">Плъзни</span>}
                  {!submitted && (
                    <div className="flex shrink-0 gap-1">
                      <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50 disabled:opacity-30" aria-label={`Премести ${item.text} нагоре`} title="Нагоре" disabled={idx === 0} onClick={(event) => { event.stopPropagation(); moveOrderingItem(idx, -1); }}>
                        <ChevronUp className="h-5 w-5" />
                      </button>
                      <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50 disabled:opacity-30" aria-label={`Премести ${item.text} надолу`} title="Надолу" disabled={idx === orderingResponse.length - 1} onClick={(event) => { event.stopPropagation(); moveOrderingItem(idx, 1); }}>
                        <ChevronDown className="h-5 w-5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {!submitted && (
              <Button className="h-16 text-xl" onClick={() => submitResponse(orderingResponse.map(i => i.id))} disabled={orderingResponse.length === 0}><Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати подреждането</span></Button>
            )}
          </div>
        ) : currentSlide.type === 'categorization' ? (
          <div className="flex-1 flex flex-col gap-6">
            <p className="text-center text-gray-500 font-medium">Изберете категория и поставете елементите</p>
            <div className="text-center text-xs font-bold text-gray-400 uppercase tracking-widest">
              {Object.keys(categorizationResponse).length}/{currentSlide.content.categoryItems?.length || 0} разпределени
            </div>
            <div className="flex flex-wrap gap-2 justify-center">
              {(currentSlide.content.categories || []).map((cat: string) => (
                <button key={cat} onClick={() => setSelectedCategory(cat)} className={`px-4 py-2 rounded-full border text-sm font-bold ${selectedCategory === cat ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white border-gray-200 text-gray-600'}`}>{cat}</button>
              ))}
            </div>
            {!submitted && (
              <div className="flex items-center justify-center">
                <Button variant="secondary" className="px-4 py-2" onClick={() => setCategorizationResponse({})}>Нулирай</Button>
              </div>
            )}
            {!submitted && (
              <div className="bg-white p-4 rounded-2xl border border-gray-100 flex flex-wrap gap-2 justify-center">
                {(currentSlide.content.categoryItems || []).filter((it: any) => !categorizationResponse[it.id]).map((it: any) => (
                  <button key={it.id} onClick={() => {
                    if (!selectedCategory) return;
                    setCategorizationResponse(prev => ({ ...prev, [it.id]: selectedCategory }));
                  }} className="px-3 py-2 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 font-semibold text-sm">{it.text}</button>
                ))}
              </div>
            )}
            <div className="grid md:grid-cols-3 gap-3">
              {(currentSlide.content.categories || []).map((cat: string) => (
                <div key={cat} className="bg-white rounded-2xl border border-gray-100 p-3">
                  <h4 className="font-black text-indigo-600 mb-2">{cat}</h4>
                  <div className="space-y-2 min-h-16">
                    {Object.entries(categorizationResponse).filter(([,c]) => c === cat).map(([itemId]) => {
                      const it = (currentSlide.content.categoryItems || []).find((x: any) => x.id === itemId);
                      if (!it) return null;
                      return (
                        <button key={itemId} disabled={submitted} onClick={() => {
                          const next = { ...categorizationResponse };
                          delete next[itemId];
                          setCategorizationResponse(next);
                        }} className="w-full text-left px-3 py-2 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 font-semibold text-sm">{it.text}</button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {!submitted && (
              <Button className="h-16 text-xl" onClick={() => submitResponse(categorizationResponse)} disabled={Object.keys(categorizationResponse).length < (currentSlide.content.categoryItems?.length || 0)}><Send className="h-5 w-5" /><span className="sm:hidden">Изпрати</span><span className="hidden sm:inline">Изпрати категоризациите</span></Button>
            )}
          </div>
) : currentSlide.type === 'labeling' ? (
          <div className="flex-1 flex flex-col gap-6">
            <p className="text-center text-gray-500 font-medium">
              Изберете етикет, после докоснете желаното място върху изображението или го провлачете. Близките зони се напасват автоматично.
            </p>
            
            {/* Label Tray */}
            {!submitted && (
              <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap gap-3 justify-center">
                {currentSlide.content.labels?.filter((label: any) => !labelPositions[label.id]).map((label: any) => (
                  <button
                    type="button"
                    key={`tray-${label.id}`}
                    aria-pressed={selectedLabelId === label.id}
                    className={`min-h-12 touch-manipulation px-4 py-3 rounded-xl border-2 font-bold text-indigo-700 transition-colors ${selectedLabelId === label.id ? 'bg-indigo-100 border-indigo-500 ring-2 ring-indigo-200' : 'bg-indigo-50 border-indigo-100 hover:bg-indigo-100'}`}
                    onClick={() => setSelectedLabelId(label.id)}
                  >
                    {label.text}
                  </button>
                ))}
                {currentSlide.content.labels?.every((label: any) => labelPositions[label.id]) && (
                  <p className="text-xs text-gray-500 italic">Всички етикети са върху изображението. Докоснете етикет, за да го преместите.</p>
                )}
              </div>
            )}

            <div 
              id="student-label-container"
              className={`relative w-full aspect-video bg-gray-100 rounded-3xl overflow-hidden border-2 touch-manipulation ${selectedLabelId ? 'border-indigo-500 cursor-crosshair' : 'border-gray-200'}`}
              onClick={(event) => {
                if (submitted || !selectedLabelId) return;
                placeLabelNearTarget(selectedLabelId, event.clientX, event.clientY);
              }}
            >
              {currentSlide.content.imageUrl && (
                <img src={currentSlide.content.imageUrl} className="absolute inset-0 w-full h-full object-cover opacity-60" alt="BG" />
              )}
              
              {/* Drop Zones */}
              <div className="absolute inset-0 pointer-events-none">
                {currentSlide.content.labels?.map((label: any) => (
                  <div 
                    key={`zone-${label.id}`}
                    className="absolute border-2 border-dashed border-white bg-white/40 rounded-lg flex items-center justify-center"
                    style={{
                      left: `${label.x}%`,
                      top: `${label.y}%`,
                      width: '100px',
                      height: '40px',
                      transform: 'translate(-50%, -50%)'
                    }}
                  >
                    <div className="w-1 h-1 bg-white rounded-full" />
                  </div>
                ))}
              </div>

              <div className="absolute inset-0">
                {currentSlide.content.labels?.map((label: any, idx: number) => {
                  const pos = labelPositions[label.id];
                  if (!pos) return null;

                  return (
                    <motion.div
                      key={label.id}
                      drag={!submitted}
                      dragMomentum={false}
                      onTap={() => setSelectedLabelId(label.id)}
                      onClick={(event) => event.stopPropagation()}
                      onDragEnd={(event) => {
                        const draggedRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                        placeLabelNearTarget(
                          label.id,
                          draggedRect.left + draggedRect.width / 2,
                          draggedRect.top + draggedRect.height / 2,
                          draggedRect.width,
                          draggedRect.height
                        );
                      }}
                      whileDrag={{ scale: 1.05 }}
                      className={`absolute cursor-grab active:cursor-grabbing touch-none select-none bg-white px-4 py-3 rounded-xl shadow-xl border-2 font-bold text-indigo-700 z-10 min-h-12 min-w-[112px] text-center ${selectedLabelId === label.id ? 'border-amber-400 ring-4 ring-amber-200' : 'border-indigo-500'}`}
                      style={{ 
                        left: `${pos.x}%`, 
                        top: `${pos.y}%`,
                        transform: 'translate(-50%, -50%)'
                      }}
                    >
                      {label.text}
                    </motion.div>
                  );
                })}
              </div>
            </div>
            {!submitted && (
              <Button 
                className="h-16 text-xl" 
                onClick={() => submitResponse(labelPositions)}
                disabled={Object.keys(labelPositions).length < (currentSlide.content.labels?.length || 0)}
              >
                Готово
              </Button>
            )}
          </div>
        ) : null}
        </div>
          </>
        )}

        {submitted && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm sm:p-6">
            <motion.div 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-[2rem] bg-white p-5 text-center shadow-2xl sm:rounded-[2.5rem] sm:p-8"
            >
              {feedback ? (
                <>
                  {feedback.isCorrect === null ? (
                    <>
                      <div className="w-20 h-20 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600">
                        <CheckCircle2 className="w-12 h-12" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black text-indigo-600">Отговорът е приет</h3>
                        <p className="text-gray-500 font-bold">{feedback.message || 'Без автоматично точкуване за този екран.'}</p>
                      </div>
                    </>
                  ) : feedback.isCorrect ? (
                    <>
                      <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center text-green-600">
                        <CheckCircle2 className="w-12 h-12" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black text-green-600">Вярно!</h3>
                        <p className="text-gray-500 font-bold">
                          {feedback.pointsEarned > 0 ? `+${feedback.pointsEarned} точки` : 'Точките за този въпрос вече са отчетени.'}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center text-red-600">
                        <XCircle className="w-12 h-12" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black text-red-600">Грешно</h3>
                        {feedback.message && <p className="text-gray-500 font-bold">{feedback.message}</p>}
                        {feedback.pointsEarned > 0 && <p className="font-bold text-emerald-700">Добавени: +{feedback.pointsEarned} точки</p>}
                        <p className="text-gray-500 font-bold">Можеш да използваш подсказката и да опиташ отново.</p>
                      </div>
                    </>
                  )}
                  {feedback.isCorrect === false && (
                    <div className="w-full rounded-2xl bg-amber-50 p-4 text-left">
                      {showHint && <p className="mb-3 text-sm font-medium text-amber-900">{currentSlide?.content?.hint || 'Прегледай внимателно условието и опитай с друга стратегия.'}</p>}
                      {attemptNumber < 2 && (
                        <Button className="w-full" onClick={retryQuestion}>
                          <ChevronRight className="h-4 w-4" /><span className="sm:hidden">Опитай пак</span><span className="hidden sm:inline">{showHint ? 'Опитай отново' : 'Виж подсказка и опитай пак'}</span>
                        </Button>
                      )}
                    </div>
                  )}
                  <div className="w-full h-px bg-gray-100 my-2" />
                  <div className="text-sm font-bold text-gray-400 uppercase tracking-widest">Общ резултат</div>
                  <div className="text-3xl font-black text-indigo-600">{feedback.totalScore}</div>
                </>
              ) : (
                <>
                  <Loader2 className="w-12 h-12 text-indigo-600 animate-spin" />
                  <span className="text-xl font-bold">Отговорът е изпратен!</span>
                </>
              )}
            </motion.div>
          </div>
        )}
      </main>
    </div>
  );
};

export default function App() {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('teacher_user');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      console.error("Failed to parse user from localStorage", e);
      return null;
    }
  });

  const handleLogin = (user: User) => {
    setUser(user);
    localStorage.setItem('teacher_user', JSON.stringify(user));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('teacher_user');
    localStorage.removeItem('token');
  };

  if (!user) {
    return (
      <Router>
        <div className="min-h-screen bg-slate-50 font-sans text-gray-900">
          <Routes>
            <Route path="/join" element={<StudentJoin />} />
            <Route path="/play" element={<StudentView />} />
            <Route path="*" element={<Auth onLogin={handleLogin} />} />
          </Routes>
        </div>
      </Router>
    );
  }

  return (
    <Router>
      <div className="min-h-screen bg-slate-50 font-sans text-gray-900">
        <Routes>
          <Route path="/reports" element={<ReportsDashboard user={user} />} />
          <Route path="/library" element={<SharedLibrary />} />
          <Route path="/reports/:id" element={<ReportDetail user={user} />} />
          <Route path="/" element={<Dashboard user={user} onLogout={handleLogout} />} />
          <Route path="/edit/:id" element={<Editor user={user} />} />
          <Route path="/host/:id" element={<HostView user={user} />} />
          <Route path="/join" element={<StudentJoin />} />
          <Route path="/play" element={<StudentView />} />
        </Routes>
      </div>
    </Router>
  );
}
