import { Download, Edit2, Layout, Play, Trash2, Share2, BookOpen } from 'lucide-react';
import { Button } from '../ui/Button';

interface PresentationItem {
  id: string;
  title?: string;
  is_shared?: number;
  copied_from_author?: string | null;
}

interface PresentationsListProps {
  presentations: PresentationItem[];
  onEdit: (id: string) => void;
  onHost: (id: string) => void;
  onExport: (presentation: PresentationItem) => void;
  onDelete: (id: string) => void;
  onToggleShare: (id: string, isShared: boolean) => void;
}

export const PresentationsList = ({
  presentations,
  onEdit,
  onHost,
  onExport,
  onDelete,
  onToggleShare
}: PresentationsListProps) => {
  if (presentations.length === 0) {
    return (
      <div className="text-center py-20 bg-gray-50 rounded-3xl border-2 border-dashed border-gray-200 m-4">
        <p className="text-gray-400">Нямате създадени презентации още.</p>
      </div>
    );
  }

  return (
    <>
      {presentations.map((presentation) => (
        <div
          key={presentation.id}
          className="flex items-center justify-between gap-2 px-2 py-3 sm:gap-4 sm:px-6 sm:py-4 border-b border-gray-100 last:border-b-0 hover:bg-indigo-50/40 transition-colors"
        >
          <div className="min-w-0 flex items-center gap-2 sm:gap-4">
            <div className="p-2.5 bg-indigo-50 rounded-xl text-indigo-600 shrink-0" aria-hidden="true">
              <Layout className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-gray-900 truncate">{presentation.title || 'Без заглавие'}</h3>
              {presentation.copied_from_author && <p className="mt-0.5 text-xs text-gray-500">Копие от {presentation.copied_from_author}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            <Button variant="secondary" className="hidden h-11 w-11 !px-0 !py-0 md:flex md:w-auto md:!px-3 md:!py-2 lg:!px-4" onClick={() => onEdit(presentation.id)} title="Редактиране" aria-label={`Редактирай ${presentation.title || 'презентация'}`}>
              <Edit2 className="w-4 h-4 text-indigo-600" /><span className="hidden lg:inline">Редактирай</span>
            </Button>
            <Button variant="primary" className="h-11 w-11 px-0 lg:w-auto lg:px-4" onClick={() => onHost(presentation.id)} title="Стартиране на урок" aria-label={`Стартирай ${presentation.title || 'презентация'}`}>
              <Play className="w-4 h-4 text-white fill-current" /><span className="hidden lg:inline">Пусни</span>
            </Button>
            <Button variant="secondary" className="h-11 w-11 !px-0 !py-0" onClick={() => onExport(presentation)} title="Изтегляне на файл" aria-label={`Експортирай ${presentation.title || 'презентация'}`}>
              <Download className="w-4 h-4 text-indigo-600" />
            </Button>
            <Button variant={presentation.is_shared ? 'primary' : 'secondary'} className="h-11 w-11 !px-0 !py-0" onClick={() => onToggleShare(presentation.id, !!presentation.is_shared)} title={presentation.is_shared ? 'Премахни от библиотеката' : 'Сподели в библиотеката'} aria-label={presentation.is_shared ? 'Премахни урока от библиотеката' : 'Сподели урока в библиотеката'}>
              {presentation.is_shared ? <BookOpen className="w-4 h-4" /> : <Share2 className="w-4 h-4 text-indigo-600" />}
            </Button>
            <Button variant="danger" className="h-11 w-11 px-0" onClick={() => onDelete(presentation.id)} title="Изтриване" aria-label={`Изтрий ${presentation.title || 'презентация'}`}>
              <Trash2 className="w-4 h-4 text-rose-600" />
            </Button>
          </div>
        </div>
      ))}
    </>
  );
};
