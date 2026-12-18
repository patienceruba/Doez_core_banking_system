import React from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { BrandLogo } from "./BrandLogo";

export const Card: React.FC<React.PropsWithChildren<{
    className?: string;
    movable?: boolean;
    resizable?: boolean;
    title?: string;
}>> = ({ children, className = "", movable = false, resizable = false }) => {
    const [pos, setPos] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [dragging, setDragging] = React.useState(false);
    const [isMoved, setIsMoved] = React.useState(false);
    const startRef = React.useRef({ mouseX: 0, mouseY: 0, startX: 0, startY: 0 });

    const handleDragStart = (e: React.MouseEvent) => {
        if (!movable) return;
        if ((e.target as HTMLElement).closest("button") || (e.target as HTMLElement).closest("input") || (e.target as HTMLElement).closest("select") || (e.target as HTMLElement).closest("a")) return;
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
                zIndex: dragging ? 40 : (isMoved ? 30 : undefined),
            }}
            className={`bg-white rounded-xl shadow-sm border border-slate-200 relative group/card transition-shadow ${
                resizable ? "resize-y overflow-auto min-h-[60px]" : ""
            } ${dragging ? "ring-2 ring-indigo-500 shadow-xl opacity-95" : "hover:shadow-md"} ${className}`}
        >
            {/* Movable Card Drag Grip (Hover only or when moved) */}
            {movable && (
                <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover/card:opacity-100 transition-opacity z-10 pointer-events-auto select-none no-print">
                    {isMoved && (
                        <button
                            type="button"
                            onClick={() => {
                                setPos({ x: 0, y: 0 });
                                setIsMoved(false);
                            }}
                            className="w-5 h-5 rounded-md bg-slate-100/90 hover:bg-indigo-100 text-slate-500 hover:text-indigo-600 text-[10px] flex items-center justify-center shadow-xs transition"
                            title="Reset card position"
                        >
                            ↺
                        </button>
                    )}
                    <span
                        onMouseDown={handleDragStart}
                        className="w-5 h-5 rounded-md bg-slate-100/90 hover:bg-slate-200/90 text-slate-400 hover:text-slate-700 text-xs flex items-center justify-center cursor-move shadow-xs select-none"
                        title="Drag to move card anywhere on screen"
                    >
                        ⠿
                    </span>
                </div>
            )}
            {children}
        </div>
    );
};

export const MovablePanel: React.FC<React.PropsWithChildren<{
    title?: string;
    className?: string;
    onClose?: () => void;
}>> = ({ title, className = "", onClose, children }) => {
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
            className={`bg-white rounded-2xl shadow-xl border border-slate-200 resize overflow-auto relative ${
                dragging ? "ring-2 ring-indigo-500 shadow-2xl" : ""
            } ${className}`}
        >
            {title && (
                <div
                    onMouseDown={handleMouseDown}
                    className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-100 cursor-move select-none rounded-t-2xl"
                >
                    <span className="font-bold text-xs text-slate-700 flex items-center gap-1.5">
                        <span className="text-slate-400 font-mono">⠿</span> {title}
                    </span>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-xs text-slate-400 hover:text-rose-600 px-1.5 py-0.5 rounded hover:bg-slate-200/50"
                        >
                            ✕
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
> = ({ variant = "primary", size = "md", className = "", loading, disabled, children, ...rest }) => {
    const base = "inline-flex items-center justify-center rounded-lg font-medium transition cursor-pointer select-none disabled:opacity-50 disabled:pointer-events-none shadow-2xs";
    const sizes = {
        xs: "px-2 py-0.5 text-[11px]",
        sm: "px-2.5 py-1 text-xs",
        md: "px-3.5 py-2 text-sm",
        lg: "px-5 py-2.5 text-base font-semibold",
    }[size] || "px-3.5 py-2 text-sm";

    const variants = {
        primary: "bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800 shadow-indigo-500/20",
        secondary: "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:text-slate-900 active:bg-slate-100",
        ghost: "bg-transparent text-slate-700 hover:bg-slate-100 active:bg-slate-200 border border-slate-300",
        danger: "bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800 shadow-rose-500/20",
        success: "bg-emerald-600 text-white hover:bg-emerald-700 active:bg-emerald-800 shadow-emerald-500/20",
    }[variant];

    return (
        <motion.button
            whileTap={{ scale: 0.975 }}
            transition={{ type: "spring", stiffness: 500, damping: 28 }}
            className={`${base} ${sizes} ${variants} ${className}`}
            disabled={disabled || Boolean(loading)}
            {...(rest as any)}
        >
            {children}
        </motion.button>
    );
};

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className = "", ...rest }) => (
    <input
        className={`w-full rounded-lg border border-slate-300 px-3 py-2 text-sm transition-all focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none hover:border-slate-400 placeholder:text-slate-400 ${className}`}
        {...rest}
    />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className = "", ...rest }) => (
    <select
        className={`w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white transition-all focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none hover:border-slate-400 ${className}`}
        {...rest}
    />
);

export const Label: React.FC<React.PropsWithChildren<{ htmlFor?: string }>> = ({ children, htmlFor }) => (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-slate-700 mb-1">{children}</label>
);

export const Field: React.FC<React.PropsWithChildren<{ label: string }>> = ({ label, children }) => (
    <div className="space-y-1">
        <Label>{label}</Label>
        {children}
    </div>
);

export const Badge: React.FC<React.PropsWithChildren<{
    color?: "green" | "red" | "gray" | "blue" | "amber" | "yellow" | "purple";
    animate?: boolean;
}>> = ({
    children,
    color = "gray",
    animate = true,
}) => {
    const map = {
        green: "bg-emerald-50 text-emerald-700 border border-emerald-200/80",
        red: "bg-rose-50 text-rose-700 border border-rose-200/80",
        blue: "bg-indigo-50 text-indigo-700 border border-indigo-200/80",
        gray: "bg-slate-100 text-slate-700 border border-slate-200",
        amber: "bg-amber-50 text-amber-700 border border-amber-200/80",
        yellow: "bg-amber-50 text-amber-700 border border-amber-200/80",
        purple: "bg-purple-50 text-purple-700 border border-purple-200/80",
    }[color] || "bg-slate-100 text-slate-700 border border-slate-200";

    if (!animate) {
        return <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full shadow-2xs ${map}`}>{children}</span>;
    }

    return (
        <motion.span
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 500, damping: 28 }}
            className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full shadow-2xs ${map}`}
        >
            {children}
        </motion.span>
    );
};

export const MotionCard: React.FC<React.PropsWithChildren<{
    className?: string;
    onClick?: () => void;
    hoverLift?: boolean;
}>> = ({ children, className = "", onClick, hoverLift = true }) => (
    <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        whileHover={hoverLift ? { y: -2, transition: { duration: 0.15 } } : undefined}
        onClick={onClick}
        className={`bg-white rounded-xl shadow-xs border border-slate-200/90 hover:shadow-md transition-shadow ${className}`}
    >
        {children}
    </motion.div>
);

export const FadeIn: React.FC<React.PropsWithChildren<{
    className?: string;
    delay?: number;
    direction?: "up" | "down" | "none";
}>> = ({ children, className = "", delay = 0, direction = "up" }) => {
    const yOffset = direction === "up" ? 10 : direction === "down" ? -10 : 0;
    return (
        <motion.div
            initial={{ opacity: 0, y: yOffset }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -yOffset }}
            transition={{ duration: 0.22, delay, ease: [0.22, 1, 0.36, 1] }}
            className={className}
        >
            {children}
        </motion.div>
    );
};

export const StaggerContainer: React.FC<React.PropsWithChildren<{
    className?: string;
    staggerDelay?: number;
}>> = ({ children, className = "", staggerDelay = 0.05 }) => (
    <motion.div
        initial="hidden"
        animate="show"
        variants={{
            hidden: { opacity: 0 },
            show: {
                opacity: 1,
                transition: {
                    staggerChildren: staggerDelay,
                },
            },
        }}
        className={className}
    >
        {children}
    </motion.div>
);

export const StaggerItem: React.FC<React.PropsWithChildren<{ className?: string }>> = ({ children, className = "" }) => (
    <motion.div
        variants={{
            hidden: { opacity: 0, y: 10 },
            show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: "easeOut" } },
        }}
        className={className}
    >
        {children}
    </motion.div>
);

export const Modal: React.FC<React.PropsWithChildren<{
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
}>> = ({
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
    const isVisible = open !== undefined ? open : (isOpen !== undefined ? isOpen : true);
    const [position, setPosition] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [customSize, setCustomSize] = React.useState<{ width?: number; height?: number }>({});
    const [isMaximized, setIsMaximized] = React.useState(false);
    const [isDragging, setIsDragging] = React.useState(false);
    const [isResizing, setIsResizing] = React.useState(false);

    const modalRef = React.useRef<HTMLDivElement>(null);
    const dragStartRef = React.useRef<{ mouseX: number; mouseY: number; startX: number; startY: number }>({ mouseX: 0, mouseY: 0, startX: 0, startY: 0 });
    const resizeStartRef = React.useRef<{ mouseX: number; mouseY: number; startW: number; startH: number }>({ mouseX: 0, mouseY: 0, startW: 0, startH: 0 });

    // Reset position & size when reopened
    React.useEffect(() => {
        if (isVisible) {
            setPosition({ x: 0, y: 0 });
            setCustomSize({});
            setIsMaximized(false);
        }
    }, [isVisible]);

    // Handle Escape key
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

    // Handle Dragging
    const handleDragStart = (e: React.MouseEvent) => {
        if (!allowDrag || isMaximized) return;
        if ((e.target as HTMLElement).closest("button") || (e.target as HTMLElement).closest("input") || (e.target as HTMLElement).closest("select")) return;
        e.preventDefault();
        setIsDragging(true);
        dragStartRef.current = {
            mouseX: e.clientX,
            mouseY: e.clientY,
            startX: position.x,
            startY: position.y,
        };
    };

    // Handle Resizing from bottom-right corner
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

    // Create Portal to render directly in document body to escape any parent layout/transform constraints
    return createPortal(
        <AnimatePresence>
            {isVisible && (
                <div
                    onClick={(e) => {
                        if (e.target === e.currentTarget) {
                            onClose();
                        }
                    }}
                    className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-6 overflow-hidden"
                >
                    {/* Backdrop with motion fade & glassmorphism */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
                    />

                    {/* Window Container with spring scale & entry */}
                    <motion.div
                        initial={{ opacity: 0, scale: 0.94, y: 16 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 12 }}
                        transition={{ type: "spring", damping: 28, stiffness: 380 }}
                        className="w-full flex items-center justify-center pointer-events-none z-10"
                    >
                        <div
                            ref={modalRef}
                            style={{
                                transform: isMaximized ? "none" : `translate3d(${position.x}px, ${position.y}px, 0)`,
                                width: isMaximized ? "98vw" : (customSize.width ? `${customSize.width}px` : undefined),
                                height: isMaximized ? "96vh" : (customSize.height ? `${customSize.height}px` : undefined),
                                maxHeight: isMaximized ? "96vh" : (customSize.height ? "none" : "94vh"),
                            }}
                            className={`pointer-events-auto bg-white rounded-2xl shadow-2xl border border-slate-200/90 w-full ${isMaximized ? "max-w-none m-0" : maxW} ${className} flex flex-col relative transition-shadow duration-150 select-text ${
                                isDragging ? "shadow-indigo-500/25 ring-2 ring-indigo-500/40" : ""
                            }`}
                        >
                            {/* Movable Header Bar */}
                            <div
                                onMouseDown={handleDragStart}
                                onDoubleClick={() => setIsMaximized(!isMaximized)}
                                className={`flex items-center justify-between px-5 py-3.5 border-b border-slate-200/80 bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950 text-white rounded-t-2xl flex-shrink-0 select-none ${
                                    allowDrag && !isMaximized ? "cursor-move hover:bg-slate-800 active:cursor-grabbing" : ""
                                }`}
                                title={allowDrag && !isMaximized ? "Drag anywhere on header to move window • Double-click to maximize" : ""}
                            >
                                <div className="flex items-center gap-3 overflow-hidden">
                                    {allowDrag && !isMaximized && (
                                        <span className="text-slate-400 hover:text-white text-xs font-mono tracking-tighter cursor-move" title="Drag to move">
                                            ⠿
                                        </span>
                                    )}
                                    <div className="overflow-hidden">
                                        <h3 className="font-extrabold text-white text-sm sm:text-base truncate tracking-tight">{title}</h3>
                                        {subtitle && (
                                            <p className="text-[11px] text-slate-300 font-normal truncate">{subtitle}</p>
                                        )}
                                    </div>
                                </div>

                                {/* Window Control Buttons */}
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                    {/* Reset Position Button */}
                                    {(position.x !== 0 || position.y !== 0 || customSize.width || customSize.height) && !isMaximized && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setPosition({ x: 0, y: 0 });
                                                setCustomSize({});
                                            }}
                                            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 transition text-xs"
                                            title="Reset Window Position & Size"
                                        >
                                            ↺
                                        </button>
                                    )}

                                    {/* Maximize / Restore Button */}
                                    <button
                                        type="button"
                                        onClick={() => setIsMaximized(!isMaximized)}
                                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 transition text-xs"
                                        title={isMaximized ? "Restore Window Size" : "Maximize Full Screen"}
                                    >
                                        {isMaximized ? (
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 4H4v4m0 8v4h4m8 0h4v-4m0-8V4h-4" />
                                            </svg>
                                        ) : (
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                                            </svg>
                                        )}
                                    </button>

                                    {/* Close Button */}
                                    <button
                                        type="button"
                                        onClick={onClose}
                                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-rose-600 transition text-xs font-bold"
                                        title="Close Window (Esc)"
                                    >
                                        ✕
                                    </button>
                                </div>
                            </div>

                            {/* Scrollable Modal Content */}
                            <div className={`p-4 sm:p-5 overflow-y-auto flex-1 overscroll-contain ${bodyClassName || ""}`}>
                                {children}
                            </div>

                            {/* Resizable Corner Handle */}
                            {allowResize && !isMaximized && (
                                <div
                                    onMouseDown={handleResizeStart}
                                    className="absolute bottom-0 right-0 w-5 h-5 cursor-se-resize flex items-center justify-center text-slate-300 hover:text-indigo-500 select-none z-10"
                                    title="Drag to resize window"
                                >
                                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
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
    label = "Loading CBS Module...",
    sublabel = "We're here to make your work smooth and efficient.",
    fullScreen = false,
    compact = false,
}) => {
    if (compact) {
        return (
            <div className="flex items-center justify-center gap-3 p-4 text-slate-600">
                <div className="relative w-8 h-8 flex items-center justify-center">
                    <BrandLogo src="/logo.png" alt="Doez Tech" className="w-7 h-7 object-contain animate-pulse" />
                    <div className="absolute inset-0 rounded-full border-2 border-indigo-500/20 border-t-indigo-600 animate-spin" />
                </div>
                <span className="text-xs font-medium text-slate-500">{label}</span>
            </div>
        );
    }

    const content = (
        <div className="flex flex-col items-center justify-center text-center p-8 space-y-4 select-none">
            {/* Logo Container with Animated Ring & Ambient Glow */}
            <div className="relative flex items-center justify-center">
                <div className="absolute w-28 h-28 bg-gradient-to-tr from-indigo-500/20 to-teal-400/20 rounded-full blur-xl animate-pulse" />
                <div className="w-24 h-24 rounded-full border-[3px] border-slate-200/80 border-t-indigo-600 border-r-teal-500 animate-spin [animation-duration:1.2s]" />
                <div className="absolute inset-0 flex items-center justify-center p-2.5">
                    <BrandLogo
                        src="/logo.png"
                        alt="Doez Tech"
                        className="w-16 h-16 object-contain drop-shadow-sm transition-transform duration-300 animate-pulse"
                    />
                </div>
            </div>

            {/* Branded Label & Slogan */}
            <div className="space-y-1 max-w-sm">
                <p className="text-sm font-bold text-slate-800 tracking-tight flex items-center justify-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-teal-500 animate-ping" />
                    {label}
                </p>
                {sublabel && (
                    <p className="text-xs text-slate-500 font-medium tracking-normal">
                        {sublabel}
                    </p>
                )}
            </div>
        </div>
    );

    if (fullScreen) {
        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
                <div className="bg-white/95 rounded-2xl p-6 shadow-2xl border border-slate-100">
                    {content}
                </div>
            </div>
        );
    }

    return <div className="flex items-center justify-center min-h-[220px] w-full">{content}</div>;
};

export const Empty: React.FC<{ message?: string }> = ({ message = "No data" }) => (
    <div className="p-8 text-center text-slate-500 text-sm">{message}</div>
);