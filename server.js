require('dotenv').config();
const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const bcrypt = require('bcryptjs');
const AWS = require('aws-sdk');

const app = express();
const PORT = process.env.PORT || 5000;

// ================================
// MIDDLEWARE
// ================================
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ================================
// AWS DYNAMODB CONFIGURATION
// ================================
AWS.config.update({
  region: process.env.AWS_REGION,
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
});

const dynamodb = new AWS.DynamoDB.DocumentClient({
  dynamoDbCrc32: false,
});

const USERS_TABLE = 'InvoiceAppUsers';

// ================================
// EMAIL CONFIGURATION (NODEMAILER)
// ================================
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// Verify email configuration
transporter.verify((error, success) => {
  if (error) {
    console.error('❌ Email configuration error:', error);
  } else {
    console.log('✅ Email server is ready');
  }
});

// ================================
// VALIDATION HELPER FUNCTIONS
// ================================
const isValidEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

const validateRegister = (req, res, next) => {
  const { name, email, role, branch, password } = req.body;

  if (!name || !email || !role || !branch || !password) {
    return res.status(400).json({
      success: false,
      message: 'All fields are required',
    });
  }

  if (!isValidEmail(email)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid email format',
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Password must be at least 6 characters',
    });
  }

  next();
};

const validateLogin = (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Email and password are required',
    });
  }

  next();
};

const validateEmail = (req, res, next) => {
  const { email } = req.body;

  if (!email || !isValidEmail(email)) {
    return res.status(400).json({
      success: false,
      message: 'Valid email is required',
    });
  }

  next();
};

// ================================
// DATABASE HELPER FUNCTIONS
// ================================
const getUserByEmail = async (email) => {
  try {
    const result = await dynamodb
      .get({
        TableName: USERS_TABLE,
        Key: { email: email.toLowerCase() },
      })
      .promise();
    return result.Item || null;
  } catch (error) {
    console.error('❌ Get user error:', error);
    return null;
  }
};

// ================================
// ROUTES - HEALTH CHECK
// ================================
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'Invoice Backend API is running',
    timestamp: new Date().toISOString(),
    services: {
      email: 'Ready',
      database: 'Connected',
    },
  });
});

// ================================
// ROUTES - EMAIL
// ================================

// Send OTP Email
app.post('/api/email/send-otp', validateEmail, async (req, res) => {
  try {
    const { email, otpCode, name } = req.body;

    const mailOptions = {
      from: `"Invoice App" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Email Verification Code - Invoice App',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
            .otp-box { background: white; border: 2px dashed #667eea; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
            .otp-code { font-size: 32px; font-weight: bold; color: #667eea; letter-spacing: 5px; }
            .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🔐 Email Verification</h1>
            </div>
            <div class="content">
              <p>Hello ${name || 'User'},</p>
              <p>Thank you for registering with Invoice App! Please use the following verification code:</p>
              
              <div class="otp-box">
                <div class="otp-code">${otpCode}</div>
              </div>
              
              <p><strong>This code will expire in 10 minutes.</strong></p>
              <p>If you didn't request this code, please ignore this email.</p>
              
              <div class="footer">
                <p>© ${new Date().getFullYear()} Invoice App. All rights reserved.</p>
              </div>
            </div>
          </div>
        </body>
        </html>
      `,
      text: `Your verification code is: ${otpCode}\n\nThis code will expire in 10 minutes.`,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('✅ OTP email sent:', info.messageId);

    res.json({
      success: true,
      message: 'OTP sent successfully',
      messageId: info.messageId,
    });
  } catch (error) {
    console.error('❌ Error sending OTP:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send OTP email',
      error: error.message,
    });
  }
});

// Send Password Reset Email
app.post('/api/email/send-password-reset', validateEmail, async (req, res) => {
  try {
    const { email, resetCode, name } = req.body;

    const mailOptions = {
      from: `"Invoice App" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Password Reset Code - Invoice App',
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
            .reset-box { background: white; border: 2px solid #f5576c; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px; }
            .reset-code { font-size: 32px; font-weight: bold; color: #f5576c; letter-spacing: 5px; }
            .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>🔑 Password Reset</h1>
            </div>
            <div class="content">
              <p>Hello ${name || 'User'},</p>
              <p>You requested to reset your password. Please use the following code:</p>
              
              <div class="reset-box">
                <div class="reset-code">${resetCode}</div>
              </div>
              
              <p><strong>This code will expire in 30 minutes.</strong></p>
              <p>If you didn't request this, please ignore this email.</p>
              
              <div class="footer">
                <p>© ${new Date().getFullYear()} Invoice App. All rights reserved.</p>
              </div>
            </div>
          </div>
        </body>
        </html>
      `,
      text: `Your password reset code is: ${resetCode}\n\nThis code will expire in 30 minutes.`,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('✅ Password reset email sent:', info.messageId);

    res.json({
      success: true,
      message: 'Password reset email sent successfully',
      messageId: info.messageId,
    });
  } catch (error) {
    console.error('❌ Error sending password reset:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send password reset email',
      error: error.message,
    });
  }
});

// ================================
// ROUTES - AUTHENTICATION
// ================================

// Register User
app.post('/api/auth/register', validateRegister, async (req, res) => {
  try {
    const { name, email, role, branch, password } = req.body;

    // Check if user exists
    const existingUser = await getUserByEmail(email);
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User with this email already exists',
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const user = {
      email: email.toLowerCase(),
      name,
      role,
      branch,
      password: hashedPassword,
      isEmailVerified: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
    };

    // Save to DynamoDB
    await dynamodb
      .put({
        TableName: USERS_TABLE,
        Item: user,
      })
      .promise();

    console.log('✅ User registered:', email);

    res.json({
      success: true,
      message: 'Registration successful',
      user: {
        email: user.email,
        name: user.name,
        role: user.role,
        branch: user.branch,
      },
    });
  } catch (error) {
    console.error('❌ Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Registration failed',
      error: error.message,
    });
  }
});

// Login User
app.post('/api/auth/login', validateLogin, async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check for admin login
    if (
      email.toLowerCase() === process.env.ADMIN_LOGIN_EMAIL.toLowerCase() &&
      password === process.env.ADMIN_LOGIN_PASSWORD
    ) {
      console.log('✅ Admin login successful');
      return res.json({
        success: true,
        message: 'Admin login successful',
        user: {
          email: process.env.ADMIN_LOGIN_EMAIL,
          name: 'Administrator',
          role: 'Admin',
          branch: 'All',
          isAdmin: true,
        },
      });
    }

    // Regular user login
    const user = await getUserByEmail(email);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User not found',
      });
    }

    if (user.status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'Account is inactive',
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid password',
      });
    }

    // Update last login
    await dynamodb
      .update({
        TableName: USERS_TABLE,
        Key: { email: email.toLowerCase() },
        UpdateExpression: 'SET lastLoginAt = :lastLoginAt',
        ExpressionAttributeValues: {
          ':lastLoginAt': new Date().toISOString(),
        },
      })
      .promise();

    console.log('✅ User login successful:', email);

    res.json({
      success: true,
      message: 'Login successful',
      user: {
        email: user.email,
        name: user.name,
        role: user.role,
        branch: user.branch,
      },
    });
  } catch (error) {
    console.error('❌ Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Login failed',
      error: error.message,
    });
  }
});

// Check if Email Exists
app.post('/api/auth/check-email', async (req, res) => {
  try {
    const { email } = req.body;
    const user = await getUserByEmail(email);

    res.json({
      success: true,
      exists: !!user,
    });
  } catch (error) {
    console.error('❌ Check email error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to check email',
    });
  }
});

// ================================
// ROUTES - PASSWORD RESET
// ================================

// Reset Password (Update password in DynamoDB)
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { email, newPassword } = req.body;

    // Validation
    if (!email || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Email and new password are required',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters',
      });
    }

    // Check if user exists
    const user = await getUserByEmail(email);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password in DynamoDB
    await dynamodb
      .update({
        TableName: USERS_TABLE,
        Key: { email: email.toLowerCase() },
        UpdateExpression: 'SET password = :password, updatedAt = :updatedAt',
        ExpressionAttributeValues: {
          ':password': hashedPassword,
          ':updatedAt': new Date().toISOString(),
        },
      })
      .promise();

    console.log('✅ Password reset successful for:', email);

    // Send confirmation email
    try {
      const mailOptions = {
        from: `"Invoice App" <${process.env.SMTP_USER}>`,
        to: email,
        subject: 'Password Changed Successfully - Invoice App',
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <style>
              body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
              .container { max-width: 600px; margin: 0 auto; padding: 20px; }
              .header { background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
              .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
              .success-box { background: white; border-left: 4px solid #10b981; padding: 20px; margin: 20px 0; border-radius: 8px; }
              .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h1>✅ Password Changed Successfully</h1>
              </div>
              <div class="content">
                <p>Hello ${user.name},</p>
                <p>Your password has been successfully changed.</p>
                
                <div class="success-box">
                  <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
                  <p><strong>Email:</strong> ${email}</p>
                </div>
                
                <p>If you did not make this change, please contact our support team immediately.</p>
                
                <div class="footer">
                  <p>© ${new Date().getFullYear()} Invoice App. All rights reserved.</p>
                </div>
              </div>
            </div>
          </body>
          </html>
        `,
        text: `Your password has been successfully changed at ${new Date().toLocaleString()}. If you did not make this change, please contact support.`,
      };

      await transporter.sendMail(mailOptions);
      console.log('✅ Password change confirmation email sent');
    } catch (emailError) {
      console.error('⚠️ Failed to send confirmation email:', emailError);
      // Don't fail the request if email fails
    }

    res.json({
      success: true,
      message: 'Password reset successful',
    });
  } catch (error) {
    console.error('❌ Reset password error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reset password',
      error: error.message,
    });
  }
});


// ================================
// ERROR HANDLING
// ================================
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
  });
});

// ================================
// START SERVER
// ================================
app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════╗
║                                           ║
║   ✅ Invoice Backend Server Running       ║
║                                           ║
║   🌐 URL: http://localhost:${PORT}        ║
║   📧 Email: ${process.env.SMTP_USER}   ║
║   🗄️  Database: DynamoDB (${process.env.AWS_REGION})    ║
║                                           ║
╚═══════════════════════════════════════════╝
  `);
});
