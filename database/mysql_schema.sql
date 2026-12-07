-- ============================================================
-- Library Management System - MySQL Database Schema & Seed Data
-- Stack: HTML, CSS, JavaScript, Java/Python, MySQL
-- ============================================================

CREATE DATABASE IF NOT EXISTS library_management;
USE library_management;

-- 1. Users Table (Admin, Librarian, Student)
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'librarian', 'student') NOT NULL DEFAULT 'student',
    roll_no VARCHAR(40) NULL,
    department VARCHAR(80) NULL,
    phone VARCHAR(20) NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Categories Table
CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    description VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Books Table
CREATE TABLE IF NOT EXISTS books (
    id INT AUTO_INCREMENT PRIMARY KEY,
    isbn VARCHAR(30) UNIQUE,
    title VARCHAR(200) NOT NULL,
    author VARCHAR(150) NOT NULL,
    category_id INT NOT NULL,
    publisher VARCHAR(120) NULL,
    published_year INT NULL,
    shelf_location VARCHAR(40) NULL,
    total_copies INT NOT NULL DEFAULT 1,
    available_copies INT NOT NULL DEFAULT 1,
    description TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

-- 4. Book Issues & Returns Table
CREATE TABLE IF NOT EXISTS issues (
    id INT AUTO_INCREMENT PRIMARY KEY,
    book_id INT NOT NULL,
    student_id INT NOT NULL,
    issued_by INT NULL,
    issue_date DATE NOT NULL,
    due_date DATE NOT NULL,
    return_date DATE NULL,
    fine_per_day DECIMAL(10, 2) NOT NULL DEFAULT 5.00,
    fine_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    fine_paid BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('issued', 'returned') NOT NULL DEFAULT 'issued',
    notes VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 5. Activity Logs Table
CREATE TABLE IF NOT EXISTS activity_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    user_name VARCHAR(120) NOT NULL,
    action VARCHAR(100) NOT NULL,
    details VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 6. Contact Inquiries Table
CREATE TABLE IF NOT EXISTS contact_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL,
    subject VARCHAR(180) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- Sample Seed Data
-- ============================================================
INSERT IGNORE INTO categories (name, description) VALUES
('Programming', 'Software development, languages, and coding practices'),
('Database', 'Relational databases, SQL, and data modeling'),
('Computer Science', 'Core CS fundamentals, OS, algorithms, and architecture'),
('Data Science', 'Machine learning, statistics, and data analytics'),
('Mathematics', 'Discrete math, linear algebra, and probability');

INSERT IGNORE INTO books (isbn, title, author, category_id, publisher, published_year, shelf_location, total_copies, available_copies, description) VALUES
('978-1260440232', 'Java Programming', 'Herbert Schildt', 1, 'McGraw Hill', 2022, 'A-101', 5, 5, 'Complete reference for Java SE fundamentals, OOP, collections, and multithreading.'),
('978-1593279288', 'Python Basics', 'Eric Matthes', 1, 'No Starch Press', 2023, 'A-104', 4, 3, 'Hands-on introduction to Python programming and practical projects.'),
('978-0078022159', 'DBMS', 'Korth', 2, 'McGraw Hill', 2020, 'B-201', 4, 4, 'Database System Concepts covering ER models, SQL, normalization, and transactions.'),
('978-1119456339', 'Operating System', 'Galvin', 3, 'Wiley', 2021, 'C-302', 3, 2, 'Operating System Concepts covering processes, scheduling, memory, and file systems.'),
('978-1492032649', 'Hands-On Machine Learning', 'Aurelien Geron', 4, 'O''Reilly Media', 2022, 'D-105', 4, 4, 'Practical machine learning and deep learning using Scikit-Learn and TensorFlow.'),
('978-0262046305', 'Introduction to Algorithms', 'Thomas H. Cormen', 3, 'MIT Press', 2022, 'C-305', 3, 3, 'Comprehensive guide to data structures, graph algorithms, and complexity.');
