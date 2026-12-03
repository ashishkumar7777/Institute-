import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLibrary } from '../../context/LibraryContext';
import { NoticeBanner } from '../../components/common/NoticeBanner';
import { supabase } from '../../services/supabase';
import {
  CalendarCheck,
  Camera,
  Award,
  BookOpen,
  AlertCircle,
  ChevronRight,
  LogOut,
  X,
  Users,
  UploadCloud,
  Home,
  Unlock,
  Lock,
  Loader2,
  CheckCircle2,
  Pencil,
  Trash2,
  XCircle,
  UserCheck,
  Calendar as CalendarIcon,
  Phone,
  Search,
  User as UserIcon,
  KeyRound
} from 'lucide-react';

interface StudentProfile {
  id: string;
  name: string;
  phone: string;
  class_name?: string;
  fee_status: string;
  monthly_fee?: number;
  attendance_rate: number;
  enrolled_subjects: string[];
  pending_amount?: number;
}

interface TestResultRow {
  id: string;
  test_name: string;
  subject: string;
  total_marks: number;
  marks_obtained: number;
  grade: string;
  rank_in_batch: number;
  test_date: string;
  student_id: string;
}

type TeacherModal =
  | 'attendance'
  | 'notes'
  | 'marks'
  | 'assignments'
  | 'fees'
  | 'syllabus'
  | 'students'
  | 'profile'
  | null;

const formatGoogleDrivePreviewUrl = (url: string): string => {
  const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/file/d/${match[1]}/preview`;
  }
  return url.trim();
};

const computeGrade = (obtained: number, total: number): string => {
  if (total <= 0) return 'F';
  const pct = (obtained / total) * 100;
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 40) return 'D';
  return 'F';
};

export const TeacherDashboard: React.FC = () => {
  const { currentUser, logout } = useAuth();
  const { chapters } = useLibrary();
  const navigate = useNavigate();

  const [activeModal, setActiveModal] = useState<TeacherModal>(null);
  const [assignedStudents, setAssignedStudents] = useState<StudentProfile[]>([]);
  const [paidStudentIdsThisMonth, setPaidStudentIdsThisMonth] = useState<Set<string>>(new Set());
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(true);
  const [isSavingAttendance, setIsSavingAttendance] = useState<boolean>(false);
  const [nudgingStudentId, setNudgingStudentId] = useState<string | null>(null);
  const [instituteName, setInstituteName] = useState<string>("Scholar's AKademy");

  // Teacher Self PIN Update States
  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [isUpdatingPin, setIsUpdatingPin] = useState<boolean>(false);
  const [pinMessage, setPinMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const currentMonthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const currentMonthLabel = new Date().toLocaleString('en-IN', { month: 'short', year: 'numeric' });

  const teacherName = currentUser?.name || 'Prof. Rajesh Sharma';
  const teacherPhone = currentUser?.phone || '';
  const teacherSubject =
    ((currentUser as any)?.enrolled_subjects && (currentUser as any).enrolled_subjects[0]) ||
    (currentUser as any)?.subject ||
    'Mathematics';

  // Teacher's assigned classes from profiles.assigned_classes
  const assignedClasses: string[] =
    Array.isArray((currentUser as any)?.assigned_classes) && (currentUser as any).assigned_classes.length > 0
      ? (currentUser as any).assigned_classes
      : ['9th', '10th', '11th', '12th'];

  const [dbMaterials, setDbMaterials] = useState<any[]>([]);
  const [isLoadingMaterials, setIsLoadingMaterials] = useState<boolean>(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);

  const [targetClass, setTargetClass] = useState<string>(assignedClasses[0] || '10th');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [batchClassFilter, setBatchClassFilter] = useState<string>('ALL');

  // Merged Student Directory Filters & Full Profile State
  const [studentFeeFilter, setStudentFeeFilter] = useState<'ALL' | 'PAID' | 'UNPAID'>('ALL');
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>('');
  const [selectedStudentProfile, setSelectedStudentProfile] = useState<StudentProfile | null>(null);

  // Dynamic Calendar & Exam History State
  const [calendarDate, setCalendarDate] = useState<Date>(new Date());
  const [studentAttendanceHistory, setStudentAttendanceHistory] = useState<Record<string, string>>({});
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);

  const [studentExamHistory, setStudentExamHistory] = useState<TestResultRow[]>([]);
  const [isLoadingExams, setIsLoadingExams] = useState<boolean>(false);

  const [studentsTrendMap, setStudentsTrendMap] = useState<Record<string, { label: string; type: 'up' | 'down' | 'same' | 'first' }>>({});

  const [examName, setExamName] = useState<string>('Unit Test 1');
  const [examTotalMarks, setExamTotalMarks] = useState<number>(100);
  const [examDate, setExamDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [marksInputState, setMarksInputState] = useState<Record<string, number>>({});
  const [isPublishingMarks, setIsPublishingMarks] = useState<boolean>(false);

  const closeActiveModal = () => {
    handleCancelEditMaterial();
    setSelectedStudentProfile(null);
    setNewPin('');
    setConfirmPin('');
    setPinMessage(null);
    setActiveModal(null);
  };

  const handleUpdateTeacherPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMessage(null);

    if (!/^\d{6}$/.test(newPin.trim())) {
      setPinMessage({ type: 'error', text: 'Please enter a valid 6-digit numeric PIN.' });
      return;
    }

    if (newPin.trim() !== confirmPin.trim()) {
      setPinMessage({ type: 'error', text: 'New PIN and Confirm PIN do not match.' });
      return;
    }

    if (!currentUser?.id) {
      setPinMessage({ type: 'error', text: 'User session not found. Please log in again.' });
      return;
    }

    setIsUpdatingPin(true);
    try {
      const { error } = await supabase.rpc('update_student_credentials', {
        p_user_id: currentUser.id,
        p_new_phone: teacherPhone,
        p_new_pin: newPin.trim(),
      });

      if (error) throw error;

      setPinMessage({ type: 'success', text: 'Login PIN updated successfully!' });
      setNewPin('');
      setConfirmPin('');
    } catch (err: any) {
      setPinMessage({
        type: 'error',
        text: err?.message || 'Could not update PIN. Please contact institute admin.',
      });
    } finally {
      setIsUpdatingPin(false);
    }
  };

  // Fetch Dynamic Institute Name
  useEffect(() => {
    const fetchInstituteName = async () => {
      const { data } = await supabase
        .from('institutes')
        .select('name')
        .eq('id', (currentUser as any)?.institute_id || 'inst_apex_01')
        .single();
      if (data?.name) setInstituteName(data.name);
    };
    fetchInstituteName();
  }, [currentUser]);

  const fetchLiveMaterials = async () => {
    setIsLoadingMaterials(true);
    try {
      const { data, error } = await supabase
        .from('syllabus_materials')
        .select('*')
        .eq('subject', teacherSubject)
        .order('created_at', { ascending: true });

      if (!error && data) {
        const filtered = data.filter((m: any) => {
          const matClass = (m.target_class || 'All').trim();
          if (matClass.toLowerCase() === 'all') return true;
          return assignedClasses.some((ac) => ac.toLowerCase() === matClass.toLowerCase());
        });
        setDbMaterials(filtered);
      }
    } catch (err: any) {
      console.error('Error fetching teacher materials:', err.message);
    } finally {
      setIsLoadingMaterials(false);
    }
  };

  useEffect(() => {
    fetchLiveMaterials();
  }, [teacherSubject, currentUser?.id]);

  const contextChapters = chapters.filter((c: any) => {
    if (c.subject !== teacherSubject) return false;
    const chClass = (c.target_class || 'All').trim();
    if (chClass.toLowerCase() === 'all') return true;
    return assignedClasses.some((ac) => ac.toLowerCase() === chClass.toLowerCase());
  });

  const allTeacherChapters = [
    ...contextChapters.map((c: any) => ({
      id: c.id,
      title: c.title,
      chapterNumber: c.chapter_number ?? c.chapterNumber ?? 1,
      totalPages: c.total_pages ?? c.totalPages ?? '14 Pages',
      isUnlocked: c.isUnlocked ?? true,
      pdfUrl: c.pdf_url || c.pdfUrl || '',
      targetClass: c.target_class || 'All',
      isDbMaterial: false,
    })),
    ...dbMaterials.map((m: any, idx: number) => ({
      id: m.id,
      title: m.chapter_title,
      chapterNumber: contextChapters.length + idx + 1,
      totalPages: m.page_count || 'Study Notes',
      isUnlocked: m.is_unlocked ?? true,
      pdfUrl: m.pdf_url || '',
      targetClass: m.target_class || 'All',
      isDbMaterial: true,
    })),
  ];

  const unlockedCount = allTeacherChapters.filter((c) => c.isUnlocked).length;

  const handleToggleChapterLock = async (chap: any) => {
    const newStatus = !chap.isUnlocked;

    setDbMaterials((prev) =>
      prev.map((item) =>
        item.id === chap.id ? { ...item, is_unlocked: newStatus } : item
      )
    );

    if (chap.isDbMaterial) {
      setTogglingId(chap.id);
      try {
        const { error } = await supabase
          .from('syllabus_materials')
          .update({ is_unlocked: newStatus })
          .eq('id', chap.id);

        if (error) throw error;
      } catch (err: any) {
        console.error('Failed to toggle lock status:', err.message);
        setDbMaterials((prev) =>
          prev.map((item) =>
            item.id === chap.id ? { ...item, is_unlocked: !newStatus } : item
          )
        );
      } finally {
        setTogglingId(null);
      }
    }
  };

  const [chapterTitle, setChapterTitle] = useState('');
  const [rawDriveUrl, setRawDriveUrl] = useState('');
  const [pageCount, setPageCount] = useState('12 Pages');
  const [isPublishingNote, setIsPublishingNote] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  const [attendanceState, setAttendanceState] = useState<Record<string, 'PRESENT' | 'ABSENT'>>({});
  const [uploadedNotesCount, setUploadedNotesCount] = useState(4);

  const fetchStudents = async () => {
    setIsLoadingStudents(true);
    try {
      const [profilesRes, feePaymentsRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('role', 'student'),
        supabase
          .from('fee_payments')
          .select('student_id')
          .eq('fee_month', currentMonthKey)
          .eq('status', 'PAID')
      ]);

      if (profilesRes.error) throw profilesRes.error;

      const paidSet = new Set<string>(
        ((feePaymentsRes.data as any[]) || []).map((row) => row.student_id)
      );
      setPaidStudentIdsThisMonth(paidSet);

      const students = ((profilesRes.data as StudentProfile[]) || [])
        .filter((s: any) => {
          const matchesSubject = !s.enrolled_subjects
            ? true
            : Array.isArray(s.enrolled_subjects)
            ? s.enrolled_subjects.includes(teacherSubject)
            : String(s.enrolled_subjects).includes(teacherSubject);

          if (!matchesSubject) return false;

          const studentClass = (s.class_name || '10th').trim();
          return assignedClasses.some((ac) => ac.toLowerCase() === studentClass.toLowerCase());
        })
        .map((s) => ({
          ...s,
          fee_status: paidSet.has(s.id) ? 'PAID' : 'UNPAID',
        }));

      setAssignedStudents(students);

      const initialAttendance: Record<string, 'PRESENT' | 'ABSENT'> = {};
      const initialMarks: Record<string, number> = {};
      students.forEach((s) => {
        initialAttendance[s.id] = 'PRESENT';
        initialMarks[s.id] = Math.round(examTotalMarks * 0.75);
      });
      setAttendanceState(initialAttendance);
      setMarksInputState(initialMarks);

      const { data: testRows } = await supabase
        .from('test_results')
        .select('*')
        .eq('subject', teacherSubject)
        .order('test_date', { ascending: false });

      if (testRows) {
        const trendMap: Record<string, { label: string; type: 'up' | 'down' | 'same' | 'first' }> = {};
        students.forEach((s) => {
          const studentTests = testRows.filter((r) => r.student_id === s.id);
          if (studentTests.length === 0) {
            trendMap[s.id] = { label: 'New', type: 'first' };
          } else if (studentTests.length === 1) {
            trendMap[s.id] = { label: 'Baseline', type: 'first' };
          } else {
            const latestPct = (studentTests[0].marks_obtained / studentTests[0].total_marks) * 100;
            const prevPct = (studentTests[1].marks_obtained / studentTests[1].total_marks) * 100;
            const diff = Math.round(latestPct - prevPct);
            if (diff > 0) trendMap[s.id] = { label: `+${diff}%`, type: 'up' };
            else if (diff < 0) trendMap[s.id] = { label: `${diff}%`, type: 'down' };
            else trendMap[s.id] = { label: '0%', type: 'same' };
          }
        });
        setStudentsTrendMap(trendMap);
      }
    } catch (err: any) {
      console.error('Error fetching students:', err.message);
    } finally {
      setIsLoadingStudents(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, [teacherSubject, currentUser?.id]);

  useEffect(() => {
    if (assignedStudents.length > 0) {
      setMarksInputState((prev) => {
        const next: Record<string, number> = { ...prev };
        assignedStudents.forEach((s) => {
          if (next[s.id] === undefined || next[s.id] > examTotalMarks) {
            next[s.id] = Math.round(examTotalMarks * 0.75);
          }
        });
        return next;
      });
    }
  }, [examTotalMarks, assignedStudents]);

  // Sync Teacher Fee Toggle with Current Month Ledger (fee_payments)
  const handleToggleStudentFee = async (student: StudentProfile) => {
    const currentlyPaid = paidStudentIdsThisMonth.has(student.id);
    const nextStatus = currentlyPaid ? 'UNPAID' : 'PAID';

    if (currentlyPaid) {
      const ok = window.confirm(
        `Revert ${currentMonthLabel} fee for ${student.name} back to UNPAID?`
      );
      if (!ok) return;
    }

    const nextPaidSet = new Set(paidStudentIdsThisMonth);
    if (currentlyPaid) nextPaidSet.delete(student.id);
    else nextPaidSet.add(student.id);
    setPaidStudentIdsThisMonth(nextPaidSet);

    setAssignedStudents((prev) =>
      prev.map((s) => (s.id === student.id ? { ...s, fee_status: nextStatus } : s))
    );

    if (selectedStudentProfile?.id === student.id) {
      setSelectedStudentProfile({ ...selectedStudentProfile, fee_status: nextStatus });
    }

    try {
      if (currentlyPaid) {
        const { error } = await supabase
          .from('fee_payments')
          .delete()
          .eq('student_id', student.id)
          .eq('fee_month', currentMonthKey);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('fee_payments').upsert(
          {
            student_id: student.id,
            institute_id: (currentUser as any)?.institute_id || 'inst_apex_01',
            fee_month: currentMonthKey,
            amount: Number(student.monthly_fee) || 1500,
            status: 'PAID',
            payment_mode: 'CASH/UPI',
            paid_date: new Date().toISOString().split('T')[0],
          },
          { onConflict: 'student_id,fee_month' }
        );
        if (error) throw error;
      }

      await supabase
        .from('profiles')
        .update({ fee_status: nextStatus })
        .eq('id', student.id);
    } catch (err: any) {
      console.error('Failed to update fee status:', err.message);
      alert('Error updating fee status: ' + err.message);
      await fetchStudents();
    }
  };

  const handleNudgeStudentFee = async (student: StudentProfile) => {
    if (!student.phone) {
      alert(`No phone number registered for ${student.name}`);
      return;
    }

    setNudgingStudentId(student.id);
    try {
      const { error } = await supabase.functions.invoke('send-whatsapp', {
        body: {
          type: 'OVERDUE_NUDGE',
          phone: student.phone,
          studentName: student.name,
          subject: teacherSubject,
          amount: student.monthly_fee || 1500,
        },
      });

      if (error) {
        alert('Failed to send WhatsApp reminder.');
      } else {
        alert(`WhatsApp fee reminder sent to ${student.name}'s parent!`);
      }
    } catch (err: any) {
      alert('Failed to invoke WhatsApp service.');
    } finally {
      setNudgingStudentId(null);
    }
  };

  // Open Full Student Profile (Owner Style: Attendance Calendar + Exam History + Fee Status)
  const openFullStudentProfile = async (student: StudentProfile) => {
    setSelectedStudentProfile(student);
    setActiveModal('students');
    setCalendarDate(new Date());
    setIsLoadingHistory(true);
    setIsLoadingExams(true);

    try {
      const [attRes, examRes] = await Promise.all([
        supabase
          .from('attendance_records')
          .select('attendance_date, status')
          .eq('student_id', student.id)
          .eq('subject', teacherSubject),
        supabase
          .from('test_results')
          .select('*')
          .eq('student_id', student.id)
          .eq('subject', teacherSubject)
          .order('test_date', { ascending: false })
      ]);

      if (!attRes.error) {
        const historyMap: Record<string, string> = {};
        (attRes.data || []).forEach((row: any) => {
          historyMap[row.attendance_date] = row.status;
        });
        setStudentAttendanceHistory(historyMap);
      }

      if (!examRes.error) {
        setStudentExamHistory(examRes.data || []);
      }
    } catch (err: any) {
      console.error('Failed to load full student profile:', err.message);
    } finally {
      setIsLoadingHistory(false);
      setIsLoadingExams(false);
    }
  };

  const visibleStudents = assignedStudents.filter((s) =>
    batchClassFilter === 'ALL'
      ? true
      : (s.class_name || '10th').toLowerCase() === batchClassFilter.toLowerCase()
  );

  // Filtered students for merged Student Profiles directory (Class + Paid/Unpaid + Search)
  const directoryStudents = assignedStudents.filter((s) => {
    const matchesClass =
      batchClassFilter === 'ALL' ||
      (s.class_name || '10th').toLowerCase() === batchClassFilter.toLowerCase();

    const isPaid = paidStudentIdsThisMonth.has(s.id);
    const matchesFee =
      studentFeeFilter === 'ALL' ||
      (studentFeeFilter === 'PAID' && isPaid) ||
      (studentFeeFilter === 'UNPAID' && !isPaid);

    const q = studentSearchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.name.toLowerCase().includes(q) ||
      (s.phone && s.phone.includes(q));

    return matchesClass && matchesFee && matchesSearch;
  });

  const paidCount = assignedStudents.filter((s) => paidStudentIdsThisMonth.has(s.id)).length;
  const unpaidCount = assignedStudents.length - paidCount;

  const toggleAttendance = (id: string) => {
    setAttendanceState((prev) => ({
      ...prev,
      [id]: prev[id] === 'PRESENT' ? 'ABSENT' : 'PRESENT',
    }));
  };

  const markAllPresent = () => {
    const updated: Record<string, 'PRESENT' | 'ABSENT'> = { ...attendanceState };
    visibleStudents.forEach((s) => {
      updated[s.id] = 'PRESENT';
    });
    setAttendanceState(updated);
  };

  const handleSaveAttendance = async () => {
    if (visibleStudents.length === 0) return;
    setIsSavingAttendance(true);

    try {
      const today = new Date().toISOString().split('T')[0];
      const formattedDate = new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
      });

      const records = visibleStudents.map((s) => ({
        institute_id: (currentUser as any)?.institute_id || 'inst_apex_01',
        student_id: s.id,
        teacher_id: currentUser?.id,
        subject: teacherSubject,
        attendance_date: today,
        status: attendanceState[s.id] || 'PRESENT',
      }));

      const { error } = await supabase
        .from('attendance_records')
        .upsert(records, { onConflict: 'student_id,attendance_date,subject' });

      if (error) throw error;

      const absentStudents = visibleStudents.filter(
        (s) => attendanceState[s.id] === 'ABSENT' && Boolean(s.phone)
      );

      absentStudents.forEach((student) => {
        supabase.functions.invoke('send-whatsapp', {
          body: {
            phone: student.phone,
            studentName: student.name,
            subject: teacherSubject,
            date: formattedDate,
          },
        });
      });

      const absentCount = absentStudents.length;
      alert(
        `Attendance saved for ${visibleStudents.length} student(s)! ${
          absentCount > 0
            ? `Dispatched WhatsApp absent alerts to ${absentCount} parent(s).`
            : 'All marked present.'
        }`
      );
      setActiveModal(null);
      await fetchStudents();
    } catch (err: any) {
      alert('Error saving attendance: ' + err.message);
    } finally {
      setIsSavingAttendance(false);
    }
  };

  const handlePublishExamMarks = async () => {
    if (visibleStudents.length === 0) {
      alert('No students in selected batch to grade.');
      return;
    }
    if (!examName.trim()) {
      alert('Please enter a test/exam title.');
      return;
    }
    if (examTotalMarks <= 0) {
      alert('Maximum marks must be greater than zero.');
      return;
    }

    setIsPublishingMarks(true);

    try {
      const sortedStudents = [...visibleStudents].sort((a, b) => {
        const scoreA = marksInputState[a.id] ?? 0;
        const scoreB = marksInputState[b.id] ?? 0;
        return scoreB - scoreA;
      });

      const payload = sortedStudents.map((student, index) => {
        const obtained = Math.min(examTotalMarks, Math.max(0, Number(marksInputState[student.id]) || 0));
        return {
          test_name: examName.trim(),
          subject: teacherSubject,
          total_marks: examTotalMarks,
          marks_obtained: obtained,
          grade: computeGrade(obtained, examTotalMarks),
          rank_in_batch: index + 1,
          test_date: examDate,
          student_id: student.id,
          teacher_id: currentUser?.id,
        };
      });

      const { error } = await supabase.from('test_results').insert(payload);
      if (error) throw error;

      alert(`Marks for "${examName}" published successfully! Batch ranks are now live.`);
      setActiveModal(null);
      await fetchStudents();
    } catch (err: any) {
      alert('Error publishing marks: ' + err.message);
    } finally {
      setIsPublishingMarks(false);
    }
  };

  const handleStartEditMaterial = (chap: any) => {
    setEditingMaterialId(chap.id);
    setChapterTitle(chap.title);
    setRawDriveUrl(chap.pdfUrl);
    setPageCount(chap.totalPages);
    setTargetClass(chap.targetClass || assignedClasses[0] || '10th');
    setActiveModal('notes');
  };

  const handleCancelEditMaterial = () => {
    setEditingMaterialId(null);
    setChapterTitle('');
    setRawDriveUrl('');
    setPageCount('12 Pages');
    setTargetClass(assignedClasses[0] || '10th');
  };

  const handleDeleteMaterial = async (materialId: string, title: string) => {
    const confirmDelete = window.confirm(`Are you sure you want to delete "${title}"? Students will immediately lose access.`);
    if (!confirmDelete) return;

    setDeletingMaterialId(materialId);
    try {
      const { error } = await supabase
        .from('syllabus_materials')
        .delete()
        .eq('id', materialId);

      if (error) throw error;

      setDbMaterials((prev) => prev.filter((m) => m.id !== materialId));
    } catch (err: any) {
      alert('Failed to delete: ' + err.message);
    } finally {
      setDeletingMaterialId(null);
    }
  };

  const handlePublishDrivePdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapterTitle.trim() || !rawDriveUrl.trim()) {
      alert('Please enter both the chapter name and Google Drive link.');
      return;
    }

    setIsPublishingNote(true);
    setUploadSuccess(false);

    try {
      const embedUrl = formatGoogleDrivePreviewUrl(rawDriveUrl);

      if (editingMaterialId) {
        const { error } = await supabase
          .from('syllabus_materials')
          .update({
            chapter_title: chapterTitle.trim(),
            page_count: pageCount.trim() || 'Study Notes',
            pdf_url: embedUrl,
            target_class: targetClass,
          })
          .eq('id', editingMaterialId);

        if (error) throw error;
      } else {
        const { error } = await supabase.from('syllabus_materials').insert({
          subject: teacherSubject,
          chapter_title: chapterTitle.trim(),
          page_count: pageCount.trim() || 'Study Notes',
          pdf_url: embedUrl,
          target_class: targetClass,
          is_unlocked: true,
        });

        if (error) throw error;
        setUploadedNotesCount((prev) => prev + 1);
      }

      await fetchLiveMaterials();

      setUploadSuccess(true);
      setChapterTitle('');
      setRawDriveUrl('');
      setPageCount('12 Pages');
      setTargetClass(assignedClasses[0] || '10th');
      setEditingMaterialId(null);

      setTimeout(() => {
        setUploadSuccess(false);
        setActiveModal('syllabus');
      }, 1200);
    } catch (err: any) {
      alert('Failed to save material: ' + err.message);
    } finally {
      setIsPublishingNote(false);
    }
  };

  const presentCount = visibleStudents.filter((s) => attendanceState[s.id] === 'PRESENT').length;
  const unpaidStudents = assignedStudents.filter((s) => !paidStudentIdsThisMonth.has(s.id));

  const cleanFirstName = (name: string) => {
    return name.replace(/^(Prof\.|Dr\.|Mr\.|Mrs\.)\s+/i, '').split(' ')[0];
  };

  const quickCards = [
    {
      id: 'syllabus',
      title: 'Chapter Unlocker',
      subtitle: `${unlockedCount}/${allTeacherChapters.length} Unlocked`,
      icon: BookOpen,
      iconBg: 'bg-blue-100 text-blue-600',
      cardBg: 'bg-blue-50/60 border-blue-100',
      action: () => setActiveModal('syllabus'),
    },
    {
      id: 'attendance',
      title: 'Mark Attendance',
      subtitle: `${presentCount}/${visibleStudents.length} Present today`,
      icon: CalendarCheck,
      iconBg: 'bg-emerald-100 text-emerald-600',
      cardBg: 'bg-emerald-50/60 border-emerald-100',
      action: () => setActiveModal('attendance'),
    },
    {
      id: 'students',
      title: 'Student Profiles',
      subtitle: `${assignedStudents.length} Roster • Paid/Unpaid`,
      icon: UserCheck,
      iconBg: 'bg-teal-100 text-teal-600',
      cardBg: 'bg-teal-50/60 border-teal-100',
      action: () => {
        setSelectedStudentProfile(null);
        setStudentFeeFilter('ALL');
        setStudentSearchQuery('');
        setActiveModal('students');
      },
    },
    {
      id: 'notes',
      title: 'Upload Class Notes',
      subtitle: `${uploadedNotesCount} sheets pushed`,
      icon: Camera,
      iconBg: 'bg-indigo-100 text-indigo-600',
      cardBg: 'bg-indigo-50/60 border-indigo-100',
      action: () => {
        handleCancelEditMaterial();
        setActiveModal('notes');
      },
    },
    {
      id: 'marks',
      title: 'Enter Test Marks',
      subtitle: `${examName} (Out of ${examTotalMarks})`,
      icon: Award,
      iconBg: 'bg-purple-100 text-purple-600',
      cardBg: 'bg-purple-50/60 border-purple-100',
      action: () => setActiveModal('marks'),
    },
    {
      id: 'fees',
      title: `Fee Status (${currentMonthLabel.split(' ')[0]})`,
      subtitle: `${unpaidStudents.length} student(s) pending`,
      icon: AlertCircle,
      iconBg: 'bg-rose-100 text-rose-600',
      cardBg: 'bg-rose-50/60 border-rose-100',
      action: () => setActiveModal('fees'),
    },
    {
      id: 'profile',
      title: 'Profile & PIN',
      subtitle: 'Account & Change PIN',
      icon: UserIcon,
      iconBg: 'bg-cyan-100 text-cyan-700',
      cardBg: 'bg-cyan-50/60 border-cyan-100',
      action: () => {
        setPinMessage(null);
        setActiveModal('profile');
      },
    },
  ];

  const filteredTeacherChapters = allTeacherChapters.filter((chap: any) =>
    classFilter === 'ALL'
      ? true
      : (chap.targetClass || 'All').toLowerCase() === classFilter.toLowerCase()
  );

  return (
    <div className="min-h-screen bg-slate-50 flex justify-center pb-20 select-none">
      <div className="w-full max-w-md bg-white min-h-screen shadow-xl flex flex-col relative overflow-x-hidden">
        
        {/* Top Header */}
        <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 px-6 pt-7 pb-10 rounded-b-[2.5rem] shadow-md text-white">
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="text-[10px] uppercase tracking-widest bg-white/20 px-2 py-0.5 rounded font-bold">
                Faculty Portal
              </span>
              <h1 className="text-2xl font-bold flex items-center gap-1.5 mt-1">
                {cleanFirstName(teacherName)} Sir <span>👨‍🏫</span>
              </h1>
              <p className="text-xs text-teal-100/90 mt-0.5 font-medium">
                {teacherSubject} • {instituteName}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={async () => {
                  await logout();
                  navigate('/login');
                }}
                title="Switch Account"
                className="w-9 h-9 rounded-full bg-white/15 backdrop-blur flex items-center justify-center text-white hover:bg-white/25 transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinMessage(null);
                  setActiveModal('profile');
                }}
                title="Profile & Change PIN"
                className="w-10 h-10 rounded-full border-2 border-white/70 overflow-hidden bg-white/20 hover:bg-white/30 flex items-center justify-center font-bold text-white shadow transition"
              >
                {cleanFirstName(teacherName).charAt(0)}
              </button>
            </div>
          </div>

          <div className="mt-3 p-3 bg-white/10 backdrop-blur rounded-2xl border border-white/15 flex items-center justify-between text-xs">
            <div>
              <p className="text-teal-200 text-[10px] font-bold uppercase">Assigned Batches</p>
              <p className="font-semibold text-white">
                {teacherSubject} ({assignedClasses.join(' • ')})
              </p>
            </div>
            <div className="text-right">
              <span className="bg-white/20 text-white font-bold text-[11px] px-2 py-1 rounded-lg">
                {assignedStudents.length} Students
              </span>
            </div>
          </div>
        </div>

        <NoticeBanner />

        {/* Quick Access Grid */}
        <div className="px-5 py-5 flex-1">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-slate-800 tracking-tight">Classroom Controls</h2>
            <span className="text-xs font-semibold text-emerald-600">
              {isLoadingStudents ? 'Loading...' : `${assignedStudents.length} Students`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            {quickCards.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.id}
                  onClick={card.action}
                  className={`p-3.5 rounded-2xl border ${card.cardBg} cursor-pointer hover:shadow-md transition-all active:scale-[0.98] flex flex-col justify-between h-28 relative`}
                >
                  <div className="flex items-center justify-between">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.iconBg} shadow-sm`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm leading-tight">{card.title}</h3>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{card.subtitle}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Compact Roster Shortcut Card (Merged with Student Profiles) */}
          <div className="mt-5 p-3.5 rounded-2xl border border-slate-200 bg-slate-50/80">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-600" /> {teacherSubject} Batch Roster
                </h3>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {paidCount} Paid • {unpaidCount} Unpaid ({currentMonthLabel})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStudentProfile(null);
                  setStudentFeeFilter('ALL');
                  setStudentSearchQuery('');
                  setActiveModal('students');
                }}
                className="px-2.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-[10px] flex items-center gap-1 shadow-xs transition"
              >
                <span>View All ({assignedStudents.length})</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            {isLoadingStudents ? (
              <div className="flex justify-center py-4 text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
            ) : assignedStudents.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-2">No students enrolled yet.</p>
            ) : (
              <div className="space-y-1.5">
                {assignedStudents.slice(0, 3).map((student) => {
                  const isPaidThisMonth = paidStudentIdsThisMonth.has(student.id);
                  return (
                    <div
                      key={student.id}
                      onClick={() => openFullStudentProfile(student)}
                      className="p-2 rounded-xl bg-white border border-slate-100 hover:border-teal-300 cursor-pointer flex items-center justify-between text-xs transition"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-teal-100 text-teal-800 font-bold flex items-center justify-center text-[10px] shrink-0">
                          {student.name.charAt(0)}
                        </div>
                        <span className="font-bold text-slate-800 truncate">{student.name}</span>
                        {student.class_name && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 shrink-0">
                            {student.class_name}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[9px] px-2 py-0.5 rounded font-bold shrink-0 ${
                          isPaidThisMonth
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {isPaidThisMonth ? 'PAID' : 'UNPAID'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Nav */}
        <div className="border-t border-slate-100 bg-white/95 backdrop-blur px-6 py-2.5 flex items-center justify-between fixed bottom-0 max-w-md w-full z-20 shadow-lg">
          <button
            onClick={closeActiveModal}
            className={`flex flex-col items-center gap-1 font-medium ${
              activeModal === null ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px]">Home</span>
          </button>
          <button
            onClick={() => setActiveModal('attendance')}
            className={`flex flex-col items-center gap-1 ${
              activeModal === 'attendance' ? 'text-emerald-600 font-medium' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <CalendarCheck className="w-5 h-5" />
            <span className="text-[10px]">Attendance</span>
          </button>
          <button
            onClick={() => setActiveModal('syllabus')}
            className={`flex flex-col items-center gap-1 ${
              activeModal === 'syllabus' ? 'text-emerald-600 font-medium' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[10px]">Syllabus</span>
          </button>
          <button
            onClick={() => {
              setSelectedStudentProfile(null);
              setActiveModal('students');
            }}
            className={`flex flex-col items-center gap-1 ${
              activeModal === 'students' ? 'text-emerald-600 font-medium' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px]">Students</span>
          </button>
          <button
            onClick={() => {
              setPinMessage(null);
              setActiveModal('profile');
            }}
            className={`flex flex-col items-center gap-1 ${
              activeModal === 'profile' ? 'text-emerald-600 font-medium' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <UserIcon className="w-5 h-5" />
            <span className="text-[10px]">Profile</span>
          </button>
        </div>

        {/* Fixed Viewport Modal Overlay */}
        {activeModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center">
            <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
              {/* Fixed Modal Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0 bg-white">
                <h3 className="font-bold text-lg text-slate-800 capitalize">
                  {activeModal === 'syllabus' && `${teacherSubject} Chapter Unlocker`}
                  {activeModal === 'attendance' && "Today's Attendance"}
                  {activeModal === 'students' && (selectedStudentProfile ? 'Student Profile' : `${teacherSubject} Student Profiles`)}
                  {activeModal === 'notes' && (editingMaterialId ? `Edit ${teacherSubject} Class Notes` : `Upload ${teacherSubject} Class Notes`)}
                  {activeModal === 'marks' && `Grade & Rank: ${teacherSubject}`}
                  {activeModal === 'fees' && `Pending Dues (${currentMonthLabel})`}
                  {activeModal === 'profile' && 'Faculty Profile & PIN'}
                </h3>
                <button
                  onClick={closeActiveModal}
                  className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Modal Body */}
              <div className="p-5 pb-8 overflow-y-auto flex-1">
                {/* 1. SYLLABUS UNLOCKER */}
                {activeModal === 'syllabus' && (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-blue-50 border border-blue-100 rounded-xl flex items-center justify-between">
                      <div>
                        <p className="font-bold text-blue-900">{teacherSubject} ({allTeacherChapters.length} Chapters)</p>
                        <p className="text-[10px] text-blue-600 mt-0.5">
                          Assigned: {assignedClasses.join(', ')}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          handleCancelEditMaterial();
                          setActiveModal('notes');
                        }}
                        className="px-2.5 py-1.5 bg-blue-600 text-white rounded-lg text-[10px] font-bold shadow hover:bg-blue-700"
                      >
                        + Add New PDF
                      </button>
                    </div>

                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {['ALL', ...assignedClasses, 'All'].map((cls) => (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => setClassFilter(cls)}
                          className={`px-2.5 py-1 rounded-lg font-bold text-[10px] border transition shrink-0 ${
                            classFilter === cls
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {cls === 'ALL' ? 'All Tabs' : cls === 'All' ? 'General' : cls}
                        </button>
                      ))}
                    </div>

                    {isLoadingMaterials ? (
                      <div className="flex justify-center py-6 text-slate-400">
                        <Loader2 className="w-5 h-5 animate-spin" />
                      </div>
                    ) : filteredTeacherChapters.length === 0 ? (
                      <p className="text-center text-slate-400 py-6 text-xs">
                        No notes found for this class filter.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {filteredTeacherChapters.map((chap: any) => (
                          <div
                            key={chap.id}
                            className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 bg-slate-50 hover:border-slate-200 transition"
                          >
                            <div className="pr-2 flex-1 min-w-0">
                              <span className="font-bold text-slate-800 block truncate">
                                Ch {chap.chapterNumber}: {chap.title}
                              </span>
                              <span className="block text-[10px] text-slate-400">
                                {chap.totalPages} •{' '}
                                <strong className="text-indigo-600">
                                  {chap.targetClass === 'All' ? 'All Classes' : `${chap.targetClass || 'All'} Class`}
                                </strong>
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={togglingId === chap.id}
                                onClick={() => handleToggleChapterLock(chap)}
                                className={`px-2.5 py-1.5 rounded-lg font-bold text-[10px] flex items-center gap-1 transition active:scale-95 shadow-xs ${
                                  chap.isUnlocked
                                    ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                    : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                                }`}
                              >
                                {togglingId === chap.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : chap.isUnlocked ? (
                                  <>
                                    <Unlock className="w-3 h-3 text-emerald-600" />
                                    <span>Unlocked</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-3 h-3 text-rose-600" />
                                    <span>Locked</span>
                                  </>
                                )}
                              </button>

                              {chap.isDbMaterial && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditMaterial(chap)}
                                    title="Edit Note Details"
                                    className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition active:scale-95"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    disabled={deletingMaterialId === chap.id}
                                    onClick={() => handleDeleteMaterial(chap.id, chap.title)}
                                    title="Delete Note"
                                    className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition active:scale-95 disabled:opacity-50"
                                  >
                                    {deletingMaterialId === chap.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 2. ATTENDANCE SUBMISSION */}
                {activeModal === 'attendance' && (
                  <div className="space-y-3">
                    {assignedClasses.length > 1 && (
                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {['ALL', ...assignedClasses].map((cls) => (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => setBatchClassFilter(cls)}
                            className={`px-2.5 py-1 rounded-lg font-bold text-[10px] border transition shrink-0 ${
                              batchClassFilter === cls
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {cls === 'ALL' ? 'All Assigned' : `${cls} Class`}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between bg-emerald-50 border border-emerald-100 p-3 rounded-xl text-xs">
                      <div>
                        <span className="text-emerald-800 font-bold">
                          {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <p className="text-emerald-600 mt-0.5">{presentCount} of {visibleStudents.length} present</p>
                      </div>
                      <button
                        onClick={markAllPresent}
                        className="bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-lg hover:bg-emerald-700 shadow-sm"
                      >
                        All Present
                      </button>
                    </div>

                    <div className="space-y-2">
                      {visibleStudents.map((s) => {
                        const isPresent = attendanceState[s.id] === 'PRESENT';
                        return (
                          <div
                            key={s.id}
                            onClick={() => toggleAttendance(s.id)}
                            className="flex items-center justify-between p-3 rounded-xl border border-slate-100 bg-slate-50/80 cursor-pointer hover:bg-slate-100 transition"
                          >
                            <div>
                              <div className="flex items-center gap-1.5">
                                <p className="font-bold text-xs text-slate-800">{s.name}</p>
                                {s.class_name && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">
                                    {s.class_name}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400">Current: {s.attendance_rate ?? 100}%</p>
                            </div>
                            <span
                              className={`w-8 h-8 rounded-full font-bold flex items-center justify-center text-xs transition ${
                                isPresent ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                              }`}
                            >
                              {isPresent ? 'P' : 'A'}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      disabled={isSavingAttendance || visibleStudents.length === 0}
                      onClick={handleSaveAttendance}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-2"
                    >
                      {isSavingAttendance && <Loader2 className="w-4 h-4 animate-spin" />}
                      Save & Submit Attendance
                    </button>
                  </div>
                )}

                {/* 3. MERGED STUDENT PROFILES + ROSTER + FULL PROFILE VIEW */}
                {activeModal === 'students' && (
                  <div className="space-y-3.5 text-xs">
                    {selectedStudentProfile ? (
                      /* FULL STUDENT PROFILE VIEW (OWNER STYLE) */
                      <div className="space-y-4">
                        <div className="p-4 rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-700 text-white shadow-md">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center text-lg font-extrabold">
                                {selectedStudentProfile.name.charAt(0)}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h4 className="font-bold text-base leading-tight">{selectedStudentProfile.name}</h4>
                                  {selectedStudentProfile.class_name && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/20">
                                      {selectedStudentProfile.class_name} Class
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-teal-100 flex items-center gap-1 mt-1 font-mono">
                                  <Phone className="w-3 h-3" /> {selectedStudentProfile.phone || 'No Phone'}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setSelectedStudentProfile(null)}
                              className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold text-[10px] transition shrink-0"
                            >
                              ← All Students
                            </button>
                          </div>

                          {/* Key Stats Strip */}
                          <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/15 text-center">
                            <div className="bg-white/10 rounded-xl p-2">
                              <p className="text-[9px] uppercase text-teal-100 font-bold">Attendance</p>
                              <p className="text-sm font-extrabold mt-0.5">{selectedStudentProfile.attendance_rate ?? 100}%</p>
                            </div>
                            <div className="bg-white/10 rounded-xl p-2">
                              <p className="text-[9px] uppercase text-teal-100 font-bold">Monthly Fee</p>
                              <p className="text-sm font-extrabold mt-0.5">
                                ₹{(Number(selectedStudentProfile.monthly_fee) || 1500).toLocaleString('en-IN')}
                              </p>
                            </div>
                            <div className="bg-white/10 rounded-xl p-2">
                              <p className="text-[9px] uppercase text-teal-100 font-bold">{currentMonthLabel.split(' ')[0]} Fee</p>
                              <p className="text-sm font-extrabold mt-0.5">
                                {paidStudentIdsThisMonth.has(selectedStudentProfile.id) ? 'PAID' : 'UNPAID'}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Enrolled Subjects & Quick Fee Actions */}
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase text-slate-500">Enrolled Subjects</span>
                            <div className="flex flex-wrap gap-1 justify-end">
                              {(selectedStudentProfile.enrolled_subjects || [teacherSubject]).map((subj) => (
                                <span key={subj} className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                                  {subj}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                            <button
                              type="button"
                              onClick={() => handleToggleStudentFee(selectedStudentProfile)}
                              className={`flex-1 py-2 rounded-xl font-bold text-[11px] transition ${
                                paidStudentIdsThisMonth.has(selectedStudentProfile.id)
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-rose-100 hover:text-rose-800'
                                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
                              }`}
                            >
                              {paidStudentIdsThisMonth.has(selectedStudentProfile.id)
                                ? `✓ Paid for ${currentMonthLabel} (Tap to Revert)`
                                : `Mark ${currentMonthLabel} Fee Paid`}
                            </button>

                            {!paidStudentIdsThisMonth.has(selectedStudentProfile.id) && (
                              <button
                                type="button"
                                disabled={nudgingStudentId === selectedStudentProfile.id}
                                onClick={() => handleNudgeStudentFee(selectedStudentProfile)}
                                className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] flex items-center gap-1"
                              >
                                {nudgingStudentId === selectedStudentProfile.id && <Loader2 className="w-3 h-3 animate-spin" />}
                                Nudge
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Exam Performance Section */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <h5 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                              <Award className="w-3.5 h-3.5 text-purple-600" /> Test & Exam History ({teacherSubject})
                            </h5>
                            {studentsTrendMap[selectedStudentProfile.id] && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-700">
                                Trend: {studentsTrendMap[selectedStudentProfile.id].label}
                              </span>
                            )}
                          </div>

                          {isLoadingExams ? (
                            <div className="flex justify-center py-4 text-slate-400">
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </div>
                          ) : studentExamHistory.length === 0 ? (
                            <p className="text-center text-slate-400 py-4 text-[11px] bg-slate-50 rounded-xl border border-slate-100">
                              No test scores recorded yet.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {studentExamHistory.map((test) => {
                                const pct = Math.round((test.marks_obtained / test.total_marks) * 100);
                                return (
                                  <div
                                    key={test.id}
                                    className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between"
                                  >
                                    <div>
                                      <span className="font-bold text-slate-800 block">{test.test_name}</span>
                                      <span className="text-[10px] text-slate-400">
                                        {new Date(test.test_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <div className="text-right">
                                        <span className="font-extrabold text-slate-800 block">
                                          {test.marks_obtained}/{test.total_marks}
                                        </span>
                                        <span className="text-[10px] text-slate-500">
                                          {pct}% • Rank #{test.rank_in_batch}
                                        </span>
                                      </div>
                                      <span className="w-7 h-7 rounded-lg bg-purple-100 text-purple-800 text-[10px] font-bold flex items-center justify-center">
                                        {test.grade}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Monthly Attendance Calendar */}
                        <div className="space-y-2">
                          <h5 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                            <CalendarIcon className="w-3.5 h-3.5 text-teal-600" /> Attendance Calendar ({teacherSubject})
                          </h5>

                          {isLoadingHistory ? (
                            <div className="flex justify-center py-4 text-slate-400">
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </div>
                          ) : (() => {
                            const yr = calendarDate.getFullYear();
                            const mo = calendarDate.getMonth();
                            const monthLabel = calendarDate.toLocaleString('default', { month: 'long', year: 'numeric' });
                            const daysInMo = new Date(yr, mo + 1, 0).getDate();
                            const firstDay = new Date(yr, mo, 1).getDay();

                            return (
                              <div className="p-3 bg-white border border-slate-200 rounded-2xl">
                                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                                  <span className="font-bold text-slate-800 text-xs">{monthLabel}</span>
                                  <div className="flex gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setCalendarDate(new Date(yr, mo - 1, 1))}
                                      className="px-2 py-0.5 rounded border border-slate-200 text-slate-600 font-bold"
                                    >
                                      ‹
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCalendarDate(new Date(yr, mo + 1, 1))}
                                      className="px-2 py-0.5 rounded border border-slate-200 text-slate-600 font-bold"
                                    >
                                      ›
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-7 gap-1 text-center font-bold text-slate-400 text-[10px] mb-1.5">
                                  <span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>
                                </div>

                                <div className="grid grid-cols-7 gap-1 text-center">
                                  {Array.from({ length: firstDay }).map((_, idx) => (
                                    <div key={`b-${idx}`} className="h-7" />
                                  ))}
                                  {Array.from({ length: daysInMo }).map((_, i) => {
                                    const day = i + 1;
                                    const dateStr = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                    const status = studentAttendanceHistory[dateStr];

                                    return (
                                      <div
                                        key={day}
                                        className={`h-7 rounded-lg flex items-center justify-center text-[10px] font-bold border ${
                                          status === 'PRESENT'
                                            ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                            : status === 'ABSENT'
                                            ? 'bg-rose-100 border-rose-300 text-rose-800'
                                            : 'bg-slate-50 border-slate-100 text-slate-400'
                                        }`}
                                      >
                                        {day}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    ) : (
                      /* MERGED ROSTER + PAID/UNPAID FILTER TABS */
                      <div className="space-y-3">
                        {/* Paid / Unpaid Filter Tabs */}
                        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setStudentFeeFilter('ALL')}
                            className={`py-1.5 rounded-lg font-bold text-[11px] transition ${
                              studentFeeFilter === 'ALL'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-500 hover:text-slate-700'
                            }`}
                          >
                            All ({assignedStudents.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setStudentFeeFilter('PAID')}
                            className={`py-1.5 rounded-lg font-bold text-[11px] transition ${
                              studentFeeFilter === 'PAID'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-slate-500 hover:text-emerald-700'
                            }`}
                          >
                            Paid ({paidCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setStudentFeeFilter('UNPAID')}
                            className={`py-1.5 rounded-lg font-bold text-[11px] transition ${
                              studentFeeFilter === 'UNPAID'
                                ? 'bg-rose-600 text-white shadow-xs'
                                : 'text-slate-500 hover:text-rose-700'
                            }`}
                          >
                            Unpaid ({unpaidCount})
                          </button>
                        </div>

                        {/* Class Filter Pills */}
                        {assignedClasses.length > 1 && (
                          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                            {['ALL', ...assignedClasses].map((cls) => (
                              <button
                                key={cls}
                                type="button"
                                onClick={() => setBatchClassFilter(cls)}
                                className={`px-2.5 py-1 rounded-lg font-bold text-[10px] border transition shrink-0 ${
                                  batchClassFilter === cls
                                    ? 'bg-teal-600 text-white border-teal-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {cls === 'ALL' ? 'All Classes' : `${cls} Class`}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Search Input */}
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            value={studentSearchQuery}
                            onChange={(e) => setStudentSearchQuery(e.target.value)}
                            placeholder="Search student name or phone..."
                            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 text-xs"
                          />
                        </div>

                        {/* Clickable Student Cards */}
                        {directoryStudents.length === 0 ? (
                          <p className="text-center text-slate-400 py-6 bg-slate-50 rounded-2xl">
                            No students match the selected filter.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {directoryStudents.map((s) => {
                              const trend = studentsTrendMap[s.id];
                              const isPaidThisMonth = paidStudentIdsThisMonth.has(s.id);
                              return (
                                <div
                                  key={s.id}
                                  onClick={() => openFullStudentProfile(s)}
                                  className="p-3 bg-white border border-slate-200 hover:border-teal-400 rounded-2xl flex items-center justify-between cursor-pointer transition shadow-2xs"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                    <div className="w-9 h-9 rounded-full bg-teal-50 text-teal-700 font-extrabold flex items-center justify-center text-xs shrink-0 border border-teal-100">
                                      {s.name.charAt(0)}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="font-bold text-slate-800 text-xs truncate">{s.name}</p>
                                        {s.class_name && (
                                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">
                                            {s.class_name}
                                          </span>
                                        )}
                                        {trend && (
                                          <span
                                            className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                              trend.type === 'up'
                                                ? 'bg-emerald-100 text-emerald-700'
                                                : trend.type === 'down'
                                                ? 'bg-rose-100 text-rose-700'
                                                : 'bg-slate-100 text-slate-600'
                                            }`}
                                          >
                                            {trend.label}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[10px] text-slate-400 mt-0.5">
                                        {s.phone} • Attendance: {s.attendance_rate ?? 100}%
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span
                                      className={`px-2 py-1 rounded-lg font-bold text-[10px] ${
                                        isPaidThisMonth
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'bg-rose-100 text-rose-700'
                                      }`}
                                    >
                                      {isPaidThisMonth ? 'PAID' : 'UNPAID'}
                                    </span>
                                    <ChevronRight className="w-4 h-4 text-slate-400" />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 4. NOTES / SYLLABUS PDF UPLOADER */}
                {activeModal === 'notes' && (
                  <form onSubmit={handlePublishDrivePdf} className="space-y-4 text-xs">
                    <div className="flex items-center justify-between p-3 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-900">
                      <div>
                        <p className="font-bold">
                          {editingMaterialId ? `Edit Notes (${teacherSubject})` : `Target Stream: ${teacherSubject}`}
                        </p>
                        <p className="text-[11px] text-indigo-700 mt-0.5">
                          Select class & paste Google Drive PDF share link.
                        </p>
                      </div>
                      {editingMaterialId && (
                        <button
                          type="button"
                          onClick={() => {
                            handleCancelEditMaterial();
                            setActiveModal('syllabus');
                          }}
                          className="text-[11px] text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-semibold"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Target Class / Grade
                      </label>
                      <select
                        value={targetClass}
                        onChange={(e) => setTargetClass(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {assignedClasses.map((cls) => (
                          <option key={cls} value={cls}>{cls} Class</option>
                        ))}
                        <option value="All">All Assigned Classes (General)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Chapter Title / Topic
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Ch 3: Trigonometry (Handwritten Notes)"
                        value={chapterTitle}
                        onChange={(e) => setChapterTitle(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Google Drive PDF Share Link
                      </label>
                      <input
                        type="url"
                        placeholder="https://drive.google.com/file/d/..."
                        value={rawDriveUrl}
                        onChange={(e) => setRawDriveUrl(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        required
                      />
                      <span className="block text-[10px] text-slate-400 mt-1">
                        Make sure file sharing is set to "Anyone with link: Viewer".
                      </span>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Document Page Count / Subtitle
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 14 Pages or Revision Handout"
                        value={pageCount}
                        onChange={(e) => setPageCount(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isPublishingNote}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl font-bold shadow-md flex items-center justify-center gap-2 transition"
                    >
                      {isPublishingNote ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving to Supabase...
                        </>
                      ) : uploadSuccess ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          {editingMaterialId ? 'Updated Successfully!' : 'Published Successfully!'}
                        </>
                      ) : (
                        <>
                          <UploadCloud className="w-4 h-4" />
                          {editingMaterialId ? 'Update Notes' : `Publish for ${targetClass === 'All' ? 'All Classes' : `${targetClass} Class`}`}
                        </>
                      )}
                    </button>
                  </form>
                )}

                {/* 5. DYNAMIC TEST MARKS ENTRY */}
                {activeModal === 'marks' && (
                  <div className="space-y-3.5 text-xs">
                    {assignedClasses.length > 1 && (
                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {['ALL', ...assignedClasses].map((cls) => (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => setBatchClassFilter(cls)}
                            className={`px-2.5 py-1 rounded-lg font-bold text-[10px] border transition shrink-0 ${
                              batchClassFilter === cls
                                ? 'bg-purple-600 text-white border-purple-600'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {cls === 'ALL' ? 'All Assigned' : `${cls} Class`}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="p-3.5 bg-purple-50/70 border border-purple-100 rounded-2xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-purple-900 text-xs">Test Configuration ({teacherSubject})</span>
                        <span className="text-[10px] bg-purple-200 text-purple-800 font-bold px-2 py-0.5 rounded-full">
                          Auto-Ranking
                        </span>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-purple-800 mb-0.5">Test Name / Title</label>
                        <input
                          type="text"
                          placeholder="e.g. Periodic Test 1 or Mid-Term Exam"
                          value={examName}
                          onChange={(e) => setExamName(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-purple-500 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-purple-800 mb-0.5">Maximum Marks</label>
                          <input
                            type="number"
                            min="1"
                            max="1000"
                            value={examTotalMarks}
                            onChange={(e) => setExamTotalMarks(Number(e.target.value) || 100)}
                            className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl font-bold text-slate-800 text-xs text-center"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-purple-800 mb-0.5">Test Date</label>
                          <input
                            type="date"
                            value={examDate}
                            onChange={(e) => setExamDate(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl font-medium text-slate-700 text-xs text-center"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-slate-400 font-bold px-1 text-[10px] uppercase">
                        <span>Enrolled Student ({visibleStudents.length})</span>
                        <span>Score / {examTotalMarks} (Grade)</span>
                      </div>

                      {visibleStudents.map((s) => {
                        const currentScore = marksInputState[s.id] ?? 0;
                        const grade = computeGrade(currentScore, examTotalMarks);

                        return (
                          <div
                            key={s.id}
                            className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-100 hover:border-slate-200 transition"
                          >
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-slate-800 text-xs block">{s.name}</span>
                                {s.class_name && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">
                                    {s.class_name}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono">{s.phone}</span>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="0"
                                max={examTotalMarks}
                                value={marksInputState[s.id] ?? ''}
                                onChange={(e) =>
                                  setMarksInputState({
                                    ...marksInputState,
                                    [s.id]: Number(e.target.value),
                                  })
                                }
                                className="w-16 p-1.5 text-center font-bold border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-purple-500 text-xs"
                              />
                              <span
                                className={`w-7 h-7 rounded-lg text-[10px] font-bold flex items-center justify-center shrink-0 ${
                                  grade === 'A+' || grade === 'A'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : grade === 'B+' || grade === 'B'
                                    ? 'bg-blue-100 text-blue-700'
                                    : 'bg-amber-100 text-amber-700'
                                }`}
                              >
                                {grade}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={isPublishingMarks || visibleStudents.length === 0}
                      onClick={handlePublishExamMarks}
                      className="w-full py-3 bg-purple-600 hover:bg-purple-700 active:scale-[0.99] disabled:bg-slate-300 text-white rounded-xl font-bold shadow-md flex items-center justify-center gap-2 transition text-xs"
                    >
                      {isPublishingMarks ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Publishing & Computing Ranks...</span>
                        </>
                      ) : (
                        <>
                          <Award className="w-4 h-4" />
                          <span>Publish & Broadcast Report Cards</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* 6. FEES NUDGE (CURRENT MONTH LEDGER) */}
                {activeModal === 'fees' && (
                  <div className="space-y-3 text-xs">
                    <p className="text-slate-500">
                      Students in your assigned batches with pending dues for <strong>{currentMonthLabel}</strong>:
                    </p>
                    {unpaidStudents.length === 0 ? (
                      <p className="text-emerald-600 font-semibold text-center py-4 bg-emerald-50 rounded-xl">
                        All students have cleared their {currentMonthLabel} fees!
                      </p>
                    ) : (
                      unpaidStudents.map((s) => (
                        <div key={s.id} className="p-3 bg-rose-50 border border-rose-100 rounded-xl flex items-center justify-between">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-slate-800">{s.name}</p>
                              {s.class_name && (
                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">
                                  {s.class_name}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-rose-600 font-semibold">
                              Fee Overdue: ₹{(Number(s.monthly_fee) || 1500).toLocaleString('en-IN')}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleToggleStudentFee(s)}
                              className="bg-emerald-600 text-white font-bold px-2 py-1 rounded-lg text-[10px] shadow-xs hover:bg-emerald-700"
                            >
                              Mark Paid
                            </button>
                            <button
                              disabled={nudgingStudentId === s.id}
                              onClick={() => handleNudgeStudentFee(s)}
                              className="bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white font-bold px-2.5 py-1 rounded-lg text-[10px] shadow-xs flex items-center gap-1 transition"
                            >
                              {nudgingStudentId === s.id ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                              Nudge
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* 7. FACULTY PROFILE & CHANGE PIN */}
                {activeModal === 'profile' && (
                  <div className="space-y-4 text-sm">
                    <div className="flex items-center gap-3 p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <div className="w-12 h-12 rounded-full bg-teal-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
                        {cleanFirstName(teacherName).charAt(0)}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-slate-800">{teacherName}</p>
                          <span className="text-[10px] bg-teal-100 text-teal-700 px-2 py-0.5 rounded font-bold">
                            Faculty
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Phone: {teacherPhone || 'Not set'}
                        </p>
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-700">Primary Subject:</span>
                        <span className="text-teal-700 font-semibold">{teacherSubject}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-200/70">
                        <span className="font-bold text-slate-700">Assigned Classes:</span>
                        <span className="text-indigo-700 font-semibold">{assignedClasses.join(', ')}</span>
                      </div>
                    </div>

                    <form
                      onSubmit={handleUpdateTeacherPin}
                      className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-teal-600" /> Change Login PIN (6 Digits)
                        </span>
                        <span className="text-[10px] text-teal-600 font-semibold">Security</span>
                      </div>

                      {pinMessage && (
                        <div
                          className={`p-2 rounded-xl text-[11px] font-semibold ${
                            pinMessage.type === 'success'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {pinMessage.text}
                        </div>
                      )}

                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter New 6-Digit PIN"
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:border-teal-500"
                        required
                      />

                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Confirm New 6-Digit PIN"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-mono focus:outline-none focus:border-teal-500"
                        required
                      />

                      <button
                        type="submit"
                        disabled={isUpdatingPin}
                        className="w-full py-2.5 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition"
                      >
                        {isUpdatingPin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{isUpdatingPin ? 'Updating PIN...' : 'Update Login PIN'}</span>
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};