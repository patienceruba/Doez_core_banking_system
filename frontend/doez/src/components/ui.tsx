import React from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
    ChevronRight,
    GripVertical,
    Inbox,
    Maximize2,
    Minimize2,
    RotateCcw,
    X,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { useLanguage } from "../context/LanguageContext";

export const Card: React.FC<
    React.PropsWithChildren<{
        className?: string;
        movable?: boolean;
        resizable?: boolean;
        title?: string;
    }>
> = ({ children, className = "", movable = false, resizable = false }) => {
    const { t } = useLanguage();
    const [pos, setPos] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [dragging, setDragging] = React.useState(false);
    const [isMoved, setIsMoved] = React.useState(false);
    const startRef = React.useRef({ mouseX: 0, mouseY: 0, startX: 0, startY: 0 });

    const handleDragStart = (e: React.MouseEvent) => {
        if (!movable) return;
        if (
            (e.target as HTMLElement).closest("button") ||
            (e.target as HTMLElement).closest("input") ||
            (e.target as HTMLElement).closest("select") ||
            (e.target as HTMLElement).closest("a")
        ) {
            return;
        }
        e.preventDefault();
        setDragging(true);
        startRef.current = {
            mouseX: e.clientX,
            mouseY: e.clientY,
            startX: pos.x,
            startY: pos.y,
        };
    };

    React.useEffect(() => {
        const onMove = (e: MouseEvent) => {
            if (!dragging) return;
            const newX = startRef.current.startX + (e.clientX - startRef.current.mouseX);
            const newY = startRef.current.startY + (e.clientY - startRef.current.mouseY);
            setPos({ x: newX, y: newY });
            if (newX !== 0 || newY !== 0) setIsMoved(true);
        };
        const onUp = () => setDragging(false);
        if (dragging) {
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
        }
        return () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };
    }, [dragging]);

    return (
        <div
            style={{
                transform: pos.x !== 0 || pos.y !== 0 ? `translate3d(${pos.x}px, ${pos.y}px, 0)` : undefined,
                zIndex: dragging ? 40 : isMoved ? 30 : undefined,
            }}
            className={`bg-paper-2 text-ink rounded-card border border-rule shadow-card relative group/card transition-shadow duration-200 min-w-0 ${
                resizable ? "resize-y overflow-auto min-h-[60px]" : "overflow-hidden"
            } ${dragging ? "ring-2 ring-accent shadow-lg opacity-95" : ""} ${className}`}
        >
            {movable && (
                <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover/card:opacity-100 transition-opacity z-10 pointer-events-auto select-none no-print">
                    {isMoved && (
                        <button
                            type="button"
                            onClick={() => {
                                setPos({ x: 0, y: 0 });
                                setIsMoved(false);
                            }}
                            className="w-6 h-6 rounded-md bg-paper-3 hover:bg-paper-2 text-muted hover:text-accent border border-rule flex items-center justify-center transition-colors"
                            title={t("Reset card position")}
                            aria-label={t("Reset card position")}
                        >
                            <RotateCcw className="w-3 h-3" />
                        </button>
                    )}
                    <span
                        onMouseDown={handleDragStart}
                        className="w-6 h-6 rounded-md bg-paper-3 hover:bg-paper-2 text-muted hover:text-ink border border-rule flex items-center justify-center cursor-move select-none"
                        title={t("Drag to move card")}
                    >
                        <GripVertical className="w-3.5 h-3.5" />
                    </span>
                </div>
            )}
            {children}
        </div>
    );
};

export const MovablePanel: React.FC<
    React.PropsWithChildren<{
        title?: string;
        className?: string;
        onClose?: () => void;
    }>
> = ({ title, className = "", onClose, children }) => {
    const { t } = useLanguage();
    const [pos, setPos] = React.useState({ x: 0, y: 0 });
    const [dragging, setDragging] = React.useState(false);
    const startRef = React.useRef({ mouseX: 0, mouseY: 0, startX: 0, startY: 0 });

    const handleMouseDown = (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest("button")) return;
        e.preventDefault();
        setDragging(true);
        startRef.current = {
            mouseX: e.clientX,
            mouseY: e.clientY,
            startX: pos.x,
            startY: pos.y,
        };
    };

    React.useEffect(() => {
        const onMove = (e: MouseEvent) => {
            if (!dragging) return;
            setPos({
                x: startRef.current.startX + (e.clientX - startRef.current.mouseX),
                y: startRef.current.startY + (e.clientY - startRef.current.mouseY),
            });
        };
        const onUp = () => setDragging(false);
        if (dragging) {
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
        }
        return () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };
    }, [dragging]);

    return (
        <div
            style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
            className={`bg-paper-2 text-ink rounded-card shadow-lg border border-rule resize overflow-auto relative ${
                dragging ? "ring-2 ring-accent" : ""
            } ${className}`}
        >
            {title && (
                <div
                    onMouseDown={handleMouseDown}
                    className="flex items-center justify-between px-4 py-2.5 bg-paper-3 border-b border-rule cursor-move select-none rounded-t-[inherit]"
                >
                    <span className="font-semibold text-xs text-ink flex items-center gap-1.5">
                        <GripVertical className="w-3.5 h-3.5 text-muted" />
                        {t(title || "")}
                    </span>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1 rounded text-muted hover:text-error hover:bg-paper-2 transition-colors"
                            aria-label={t("Close panel")}
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            )}
            <div className="p-4">{children}</div>
        </div>
    );
};

export const Button: React.FC<
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
        variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
        size?: "xs" | "sm" | "md" | "lg";
        loading?: boolean;
    }
> = ({ variant = "primary", size = "md", className = "", loading, disabled, children, title, "aria-label": ariaLabel, ...rest }) => {
    const { t } = useLanguage();
    const base =
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors duration-150 cursor-pointer select-none disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2";
    const sizes =
        {
            xs: "h-7 px-2.5 text-xs",
            sm: "h-8 px-3 text-xs",
            md: "h-9 px-3.5 text-sm",
            lg: "h-10 px-5 text-sm font-semibold",
        }[size] || "h-9 px-3.5 text-sm";

    const variants = {
        primary: "bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent-deep border border-transparent",
        secondary: "bg-paper-2 text-ink border border-rule-2 hover:bg-paper-3",
        ghost: "bg-transparent text-ink-2 hover:bg-paper-3 hover:text-ink border border-transparent",
        danger: "bg-error text-accent-ink hover:opacity-90 border border-transparent",
        success: "bg-success text-accent-ink hover:opacity-90 border border-transparent",
    }[variant];

    return (
        <motion.button
            whileTap={{ scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className={`${base} ${sizes} ${variants} ${className}`}
            disabled={disabled || Boolean(loading)}
            aria-busy={loading ? "true" : undefined}
            title={title ? t(title) : undefined}
            aria-label={ariaLabel ? t(ariaLabel) : undefined}
            {...(rest as any)}
        >
            {typeof children === "string" ? t(children) : children}
        </motion.button>
    );
};

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className = "", placeholder, ...rest }) => {
    const { t } = useLanguage();
    return (
        <input
            className={`w-full h-9 rounded-lg border border-rule-2 bg-paper-2 text-ink px-3 py-1.5 text-sm transition-colors duration-150 hover:border-muted focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-1 placeholder:text-muted ${className}`}
            placeholder={placeholder ? t(placeholder) : placeholder}
            {...rest}
        />
    );
};

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className = "", ...rest }) => (
    <select
        className={`w-full h-9 rounded-lg border border-rule-2 bg-paper-2 text-ink px-3 py-1.5 text-sm transition-colors duration-150 hover:border-muted focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-1 ${className}`}
        {...rest}
    />
);

export const Label: React.FC<React.PropsWithChildren<{ htmlFor?: string; className?: string }>> = ({
    children,
    htmlFor,
    className = "",
}) => (
    <label htmlFor={htmlFor} className={`block text-xs font-medium text-ink-2 mb-1.5 ${className}`}>
        {typeof children === "string" ? <LocalizedString text={children} /> : children}
    </label>
);

const LocalizedString: React.FC<{ text: string }> = ({ text }) => {
    const { t } = useLanguage();
    return t(text);
};

export const Field: React.FC<React.PropsWithChildren<{ label: string; htmlFor?: string; required?: boolean }>> = ({
    label,
    htmlFor,
    required,
    children,
}) => (
    <div className="space-y-1">
        <Label htmlFor={htmlFor}>
            <LocalizedString text={label} />
            {required && !label.trim().endsWith("*") && <span className="text-error ml-0.5">*</span>}
        </Label>
        {children}
    </div>
);

export const Badge: React.FC<
    React.PropsWithChildren<{
        color?: "green" | "red" | "gray" | "blue" | "amber" | "yellow" | "purple";
        animate?: boolean;
        className?: string;
    }>
> = ({ children, color = "gray", animate = false, className = "" }) => {
    const { t } = useLanguage();
    const map =
        {
            green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25",
            red: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25",
            blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25",
            gray: "bg-paper-3 text-ink-2 border border-rule",
            amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25",
            yellow: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25",
            purple: "bg-slate-500/10 text-ink-2 border border-rule-2",
        }[color] || "bg-paper-3 text-ink-2 border border-rule";

    const classes = `inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-md ${map} ${className}`;

    if (!animate) {
        return <span className={classes}>{typeof children === "string" ? t(children) : children}</span>;
    }

    return (
        <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16 }}
            className={classes}
        >
            {typeof children === "string" ? t(children) : children}
        </motion.span>
    );
};

export interface BreadcrumbItem {
    label: string;
    to?: string;
}

export const PageHeader: React.FC<{
    title: string;
    subtitle?: string;
    breadcrumbs?: BreadcrumbItem[];
    actions?: React.ReactNode;
    className?: string;
}> = ({ title, subtitle, breadcrumbs, actions, className = "" }) => {
    const { t } = useLanguage();
    return (
        <header className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-4 border-b border-rule ${className}`}>
            <div className="min-w-0 space-y-1">
                {breadcrumbs && breadcrumbs.length > 0 && (
                    <nav aria-label={t("Breadcrumb")} className="flex items-center gap-1.5 text-xs text-muted">
                        {breadcrumbs.map((crumb, idx) => (
                            <React.Fragment key={`${crumb.label}-${idx}`}>
                                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-muted/70 shrink-0" />}
                                {crumb.to ? (
                                    <Link to={crumb.to} className="hover:text-ink transition-colors">
                                        {t(crumb.label)}
                                    </Link>
                                ) : (
                                    <span className="text-ink-2 font-medium">{t(crumb.label)}</span>
                                )}
                            </React.Fragment>
                        ))}
                    </nav>
                )}
                <h1 className="font-display text-xl sm:text-2xl font-bold text-ink tracking-tight">{t(title)}</h1>
                {subtitle && <p className="text-sm text-muted max-w-[65ch]">{t(subtitle)}</p>}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
        </header>
    );
};

export const SectionHeader: React.FC<{
    title: string;
    subtitle?: string;
    actions?: React.ReactNode;
    className?: string;
}> = ({ title, subtitle, actions, className = "" }) => {
    const { t } = useLanguage();
    return (
        <div className={`flex items-center justify-between gap-4 ${className}`}>
            <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-ink">{t(title)}</h2>
                {subtitle && <p className="text-xs text-muted mt-0.5">{t(subtitle)}</p>}
            </div>
            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
    );
};

export const StatTile: React.FC<{
    label: string;
    value: React.ReactNode;
    sublabel?: React.ReactNode;
    icon?: React.ReactNode;
    className?: string;
}> = ({ label, value, sublabel, icon, className = "" }) => {
    const { t } = useLanguage();
    return (
        <div className={`bg-paper-2 border border-rule rounded-card p-4 shadow-card min-w-0 overflow-hidden ${className}`}>
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                <span className="truncate">{t(label)}</span>
                {icon && <span className="text-muted shrink-0">{icon}</span>}
            </div>
            <div className="mt-2 font-display text-lg sm:text-xl font-bold text-ink tabular-nums tracking-tight break-words">
                {value}
            </div>
            {sublabel && <div className="mt-1 text-xs text-muted">{typeof sublabel === "string" ? t(sublabel) : sublabel}</div>}
        </div>
    );
};

export const MotionCard: React.FC<
    React.PropsWithChildren<{
        className?: string;
        onClick?: () => void;
        hoverLift?: boolean;
    }>
> = ({ children, className = "", onClick, hoverLift = false }) => (
    <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        whileHover={hoverLift ? { y: -2, transition: { duration: 0.14 } } : undefined}
        onClick={onClick}
        className={`bg-paper-2 text-ink rounded-card shadow-card border border-rule transition-colors duration-150 ${className}`}
    >
        {children}
    </motion.div>
);

export const FadeIn: React.FC<
    React.PropsWithChildren<{
        className?: string;
        delay?: number;
        direction?: "up" | "down" | "none";
    }>
> = ({ children, className = "", delay = 0, direction = "up" }) => {
    const yOffset = direction === "up" ? 8 : direction === "down" ? -8 : 0;
    return (
        <motion.div
            initial={{ opacity: 0, y: yOffset }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -yOffset }}
            transition={{ duration: 0.18, delay, ease: [0.16, 1, 0.3, 1] }}
            className={className}
        >
            {children}
        </motion.div>
    );
};

export const StaggerContainer: React.FC<
    React.PropsWithChildren<{
        className?: string;
        staggerDelay?: number;
    }>
> = ({ children, className = "", staggerDelay = 0.04 }) => (
    <motion.div
        initial="hidden"
        animate="show"
        variants={{
            hidden: { opacity: 0 },
            show: {
                opacity: 1,
                transition: { staggerChildren: staggerDelay },
            },
        }}
        className={className}
    >
        {children}
    </motion.div>
);

export const StaggerItem: React.FC<React.PropsWithChildren<{ className?: string }>> = ({
    children,
    className = "",
}) => (
    <motion.div
        variants={{
            hidden: { opacity: 0, y: 6 },
            show: { opacity: 1, y: 0, transition: { duration: 0.18, ease: "easeOut" } },
        }}
        className={className}
    >
        {children}
    </motion.div>
);

export const Modal: React.FC<
    React.PropsWithChildren<{
        open?: boolean;
        isOpen?: boolean;
        title: string;
        subtitle?: string;
        onClose: () => void;
        size?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "5xl";
        className?: string;
        bodyClassName?: string;
        allowDrag?: boolean;
        allowResize?: boolean;
    }>
> = ({
    open,
    isOpen,
    title,
    subtitle,
    onClose,
    size = "lg",
    className = "",
    bodyClassName = "",
    allowDrag = true,
    allowResize = true,
    children,
}) => {
    const { t } = useLanguage();
    const isVisible = open !== undefined ? open : isOpen !== undefined ? isOpen : true;
    const [position, setPosition] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [customSize, setCustomSize] = React.useState<{ width?: number; height?: number }>({});
    const [isMaximized, setIsMaximized] = React.useState(false);
    const [isDragging, setIsDragging] = React.useState(false);
    const [isResizing, setIsResizing] = React.useState(false);

    const modalRef = React.useRef<HTMLDivElement>(null);
    const dragStartRef = React.useRef<{ mouseX: number; mouseY: number; startX: number; startY: number }>({
        mouseX: 0,
        mouseY: 0,
        startX: 0,
        startY: 0,
    });
    const resizeStartRef = React.useRef<{ mouseX: number; mouseY: number; startW: number; startH: number }>({
        mouseX: 0,
        mouseY: 0,
        startW: 0,
        startH: 0,
    });

    React.useEffect(() => {
        if (isVisible) {
            setPosition({ x: 0, y: 0 });
            setCustomSize({});
            setIsMaximized(false);
        }
    }, [isVisible]);

    React.useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isVisible) {
                onClose();
            }
        };
        if (isVisible) {
            window.addEventListener("keydown", handleKeyDown);
        }
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isVisible, onClose]);

    const handleDragStart = (e: React.MouseEvent) => {
        if (!allowDrag || isMaximized) return;
        if (
            (e.target as HTMLElement).closest("button") ||
            (e.target as HTMLElement).closest("input") ||
            (e.target as HTMLElement).closest("select")
        ) {
            return;
        }
        e.preventDefault();
        setIsDragging(true);
        dragStartRef.current = {
            mouseX: e.clientX,
            mouseY: e.clientY,
            startX: position.x,
            startY: position.y,
        };
    };

    const handleResizeStart = (e: React.MouseEvent) => {
        if (!allowResize || isMaximized) return;
        e.preventDefault();
        e.stopPropagation();
        setIsResizing(true);
        const rect = modalRef.current?.getBoundingClientRect();
        resizeStartRef.current = {
            mouseX: e.clientX,
            mouseY: e.clientY,
            startW: rect?.width || 600,
            startH: rect?.height || 500,
        };
    };

    React.useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (isDragging) {
                const deltaX = e.clientX - dragStartRef.current.mouseX;
                const deltaY = e.clientY - dragStartRef.current.mouseY;
                const newX = dragStartRef.current.startX + deltaX;
                const newY = dragStartRef.current.startY + deltaY;

                const limitX = Math.max(window.innerWidth / 2 - 100, 200);
                const limitY = Math.max(window.innerHeight / 2 - 60, 150);

                setPosition({
                    x: Math.min(Math.max(newX, -limitX), limitX),
                    y: Math.min(Math.max(newY, -limitY), limitY),
                });
            } else if (isResizing) {
                const deltaW = e.clientX - resizeStartRef.current.mouseX;
                const deltaH = e.clientY - resizeStartRef.current.mouseY;
                const newW = Math.max(340, Math.min(window.innerWidth - 30, resizeStartRef.current.startW + deltaW));
                const newH = Math.max(220, Math.min(window.innerHeight - 30, resizeStartRef.current.startH + deltaH));
                setCustomSize({ width: newW, height: newH });
            }
        };

        const handleMouseUp = () => {
            if (isDragging) setIsDragging(false);
            if (isResizing) setIsResizing(false);
        };

        if (isDragging || isResizing) {
            window.addEventListener("mousemove", handleMouseMove);
            window.addEventListener("mouseup", handleMouseUp);
        }
        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            window.removeEventListener("mouseup", handleMouseUp);
        };
    }, [isDragging, isResizing]);

    const sizeMap: Record<string, string> = {
        sm: "max-w-sm",
        md: "max-w-md",
        lg: "max-w-lg",
        xl: "max-w-xl",
        "2xl": "max-w-2xl",
        "3xl": "max-w-3xl",
        "4xl": "max-w-4xl",
        "5xl": "max-w-5xl",
    };
    const maxW = sizeMap[size] || "max-w-lg";

    return createPortal(
        <AnimatePresence>
            {isVisible && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={t(title)}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) {
                            onClose();
                        }
                    }}
                    className="fixed inset-0 z-[400] flex items-center justify-center p-3 sm:p-6 overflow-hidden"
                >
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.16 }}
                        className="fixed inset-0 bg-slate-950/60"
                    />

                    <motion.div
                        initial={{ opacity: 0, scale: 0.97, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.98, y: 6 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full flex items-center justify-center pointer-events-none z-10"
                    >
                        <div
                            ref={modalRef}
                            style={{
                                transform: isMaximized ? "none" : `translate3d(${position.x}px, ${position.y}px, 0)`,
                                width: isMaximized ? "98vw" : customSize.width ? `${customSize.width}px` : undefined,
                                height: isMaximized ? "96vh" : customSize.height ? `${customSize.height}px` : undefined,
                                maxHeight: isMaximized ? "96vh" : customSize.height ? "none" : "94vh",
                            }}
                            className={`pointer-events-auto bg-paper-2 text-ink rounded-card shadow-2xl border border-rule-2 w-full ${
                                isMaximized ? "max-w-none m-0" : maxW
                            } ${className} flex flex-col relative select-text ${
                                isDragging ? "ring-2 ring-accent" : ""
                            }`}
                        >
                            <div
                                onMouseDown={handleDragStart}
                                onDoubleClick={() => setIsMaximized(!isMaximized)}
                                className={`flex items-center justify-between px-5 py-3.5 border-b border-rule bg-chrome text-chrome-ink rounded-t-[inherit] flex-shrink-0 select-none ${
                                    allowDrag && !isMaximized ? "cursor-move active:cursor-grabbing" : ""
                                }`}
                                title={allowDrag && !isMaximized ? t("Drag header to move, double-click to maximize") : ""}
                            >
                                <div className="flex items-center gap-2.5 overflow-hidden">
                                    {allowDrag && !isMaximized && (
                                        <GripVertical className="w-4 h-4 text-chrome-muted shrink-0" />
                                    )}
                                    <div className="overflow-hidden">
                                        <h3 className="font-display font-semibold text-chrome-ink text-sm sm:text-base truncate">
                                            {t(title)}
                                        </h3>
                                        {subtitle && (
                                            <p className="text-xs text-chrome-muted font-normal truncate">{t(subtitle)}</p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-1 flex-shrink-0">
                                    {(position.x !== 0 || position.y !== 0 || customSize.width || customSize.height) &&
                                        !isMaximized && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPosition({ x: 0, y: 0 });
                                                    setCustomSize({});
                                                }}
                                                className="w-7 h-7 rounded-md flex items-center justify-center text-chrome-muted hover:text-chrome-ink hover:bg-chrome-2 transition-colors"
                                                title={t("Reset window position and size")}
                                                aria-label={t("Reset window position and size")}
                                            >
                                                <RotateCcw className="w-3.5 h-3.5" />
                                            </button>
                                        )}

                                    <button
                                        type="button"
                                        onClick={() => setIsMaximized(!isMaximized)}
                                        className="w-7 h-7 rounded-md flex items-center justify-center text-chrome-muted hover:text-chrome-ink hover:bg-chrome-2 transition-colors"
                                        title={t(isMaximized ? "Restore window size" : "Maximize window")}
                                        aria-label={t(isMaximized ? "Restore window size" : "Maximize window")}
                                    >
                                        {isMaximized ? (
                                            <Minimize2 className="w-3.5 h-3.5" />
                                        ) : (
                                            <Maximize2 className="w-3.5 h-3.5" />
                                        )}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={onClose}
                                        className="w-7 h-7 rounded-md flex items-center justify-center text-chrome-muted hover:text-accent-ink hover:bg-error transition-colors"
                                        title={t("Close window (Esc)")}
                                        aria-label={t("Close window")}
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className={`p-4 sm:p-5 overflow-y-auto flex-1 overscroll-contain ${bodyClassName || ""}`}>
                                {children}
                            </div>

                            {allowResize && !isMaximized && (
                                <div
                                    onMouseDown={handleResizeStart}
                                    className="absolute bottom-0 right-0 w-5 h-5 cursor-se-resize flex items-center justify-center text-muted hover:text-accent select-none z-10"
                                    title={t("Drag to resize window")}
                                >
                                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                        <path d="M22 22H20V20H22V22ZM22 16H20V18H22V16ZM16 22H18V20H16V22ZM22 12H20V14H22V12ZM12 22H14V20H12V22ZM18 16H16V18H18V16Z" />
                                    </svg>
                                </div>
                            )}
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    );
};

export const Spinner: React.FC<{
    label?: string;
    sublabel?: string;
    fullScreen?: boolean;
    compact?: boolean;
}> = ({
    label = "Loading CBS module…",
    sublabel = "Preparing institutional ledger and controls.",
    fullScreen = false,
    compact = false,
}) => {
    const { t } = useLanguage();
    if (compact) {
        return (
            <div className="flex items-center justify-center gap-3 p-4 text-ink-2">
                <div className="relative w-7 h-7 flex items-center justify-center">
                    <BrandLogo src="/logo.png" alt="Doez Tech" className="w-5 h-5 object-contain" />
                    <div className="absolute inset-0 rounded-full border-2 border-rule border-t-accent animate-spin" />
                </div>
                <span className="text-xs font-medium text-muted">{t(label)}</span>
            </div>
        );
    }

    const content = (
        <div className="flex flex-col items-center justify-center text-center p-8 space-y-4 select-none">
            <div className="relative flex items-center justify-center">
                <div className="w-20 h-20 rounded-full border-[2.5px] border-rule border-t-accent animate-spin [animation-duration:1s]" />
                <div className="absolute inset-0 flex items-center justify-center p-2">
                    <BrandLogo src="/logo.png" alt="Doez Tech" className="w-12 h-12 object-contain" />
                </div>
            </div>

            <div className="space-y-1 max-w-sm">
                <p className="text-sm font-semibold text-ink">{t(label)}</p>
                {sublabel && <p className="text-xs text-muted">{t(sublabel)}</p>}
            </div>
        </div>
    );

    if (fullScreen) {
        return (
            <div className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-950/60">
                <div className="bg-paper-2 rounded-card p-6 shadow-2xl border border-rule">{content}</div>
            </div>
        );
    }

    return <div className="flex items-center justify-center min-h-[220px] w-full">{content}</div>;
};

export const Empty: React.FC<{ message?: string }> = ({ message = "No records found" }) => {
    const { t } = useLanguage();
    return (
        <div className="p-8 text-center text-muted text-sm flex flex-col items-center justify-center gap-2">
            <Inbox className="w-6 h-6 text-muted/70" aria-hidden="true" />
            <span>{t(message)}</span>
        </div>
    );
};
